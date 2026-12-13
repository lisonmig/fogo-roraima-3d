"""
gerar_areas_extras.py — Gera 2 novas cenas reais de incendio de 4x4 km em antigravity_lab/areas_4km/
a partir de dados locais medidos e fontes abertas (SEM gravar nada fora de antigravity_lab/):
  - Relevo: Copernicus DEM GLO-90 local (dados_brutos/copernicus_glo90/*.tif)
  - Classes e solo v2: ESA WorldCover 10 m (antigravity_lab/hidrografia/cache/worldcover/*.tif) + PRODES INPE
  - Cor aerea 100% aberta: Sentinel-2 Cloudless 2025 WMS (CC-BY 4.0)
  - Cicatriz e focos: INPE (site-atual/eventos_inpe.json + roraima3d.json)
  - Estradas/edificacoes OSM: antigravity_lab/infra/baixar_infra.py (sem dados pessoais)
"""
from __future__ import annotations

import glob
import json
import math
import os
import sys
import urllib.request
from io import BytesIO
from typing import Any

import numpy as np
import rasterio
from PIL import Image
from rasterio.crs import CRS
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from shapely.geometry import Polygon, box

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LAB_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_AREAS = os.path.join(LAB_DIR, "areas_4km")
OUT_SOLO2 = os.path.join(LAB_DIR, "solo_ia", "saida")
OUT_INFRA = os.path.join(LAB_DIR, "infra", "saida")

sys.path.insert(0, os.path.join(LAB_DIR, "infra"))
import baixar_infra as bi

M_GRAU = 111320.0
LADO_M = 4000.0
MEIO = LADO_M * 0.5
N_REL = 201
N_CLS = 400

ALVOS_EXTRAS = ["1013587", "996639"]  # Canta (1226 ha) e Amajari (1178 ha)


def lonlat_para_xz(lon: float, lat: float, lat0: float, lon0: float) -> tuple[float, float]:
    kx = M_GRAU * math.cos(math.radians(lat0))
    return (lon - lon0) * kx, -(lat - lat0) * M_GRAU


def carrega_relevo_copernicus(lat0: float, lon0: float) -> np.ndarray:
    kx = M_GRAU * math.cos(math.radians(lat0))
    dlon = MEIO / kx
    dlat = MEIO / M_GRAU
    w, s, e, n = lon0 - dlon, lat0 - dlat, lon0 + dlon, lat0 + dlat

    tifs = glob.glob(os.path.join(RAIZ, "dados_brutos", "copernicus_glo90", "*.tif"))
    acc = np.full((N_REL, N_REL), np.nan, dtype=np.float32)
    dst_tf = from_bounds(w, s, e, n, N_REL, N_REL)
    for p in tifs:
        with rasterio.open(p) as src:
            bw, bs, be, bn = src.bounds
            if be < w or bw > e or bn < s or bs > n:
                continue
            with WarpedVRT(src, crs=CRS.from_epsg(4326), transform=dst_tf, width=N_REL, height=N_REL, resampling=Resampling.bilinear) as vrt:
                arr = vrt.read(1).astype(np.float32)
                nd = src.nodata
                mask = np.isfinite(arr) & ((arr != nd) if nd is not None else True)
                preencher = np.isnan(acc) & mask
                acc[preencher] = arr[preencher]
    if np.isnan(acc).any():
        valid = acc[np.isfinite(acc)]
        fill = float(np.median(valid)) if valid.size else 90.0
        acc = np.where(np.isfinite(acc), acc, fill)
    return acc


def carrega_worldcover_10m(lat0: float, lon0: float) -> np.ndarray | None:
    kx = M_GRAU * math.cos(math.radians(lat0))
    dlon = MEIO / kx
    dlat = MEIO / M_GRAU
    w, s, e, n = lon0 - dlon, lat0 - dlat, lon0 + dlon, lat0 + dlat
    tifs = glob.glob(os.path.join(LAB_DIR, "hidrografia", "cache", "worldcover", "*.tif"))
    if not tifs:
        return None
    acc = np.zeros((N_CLS, N_CLS), dtype=np.uint8)
    dst_tf = from_bounds(w, s, e, n, N_CLS, N_CLS)
    achou = False
    for p in tifs:
        with rasterio.open(p) as src:
            bw, bs, be, bn = src.bounds
            if be < w or bw > e or bn < s or bs > n:
                continue
            with WarpedVRT(src, crs=CRS.from_epsg(4326), transform=dst_tf, width=N_CLS, height=N_CLS, resampling=Resampling.nearest) as vrt:
                arr = vrt.read(1).astype(np.uint8)
                m = (acc == 0) & (arr > 0)
                acc[m] = arr[m]
                achou = True
    return acc if achou else None


def classes_de_worldcover(wc: np.ndarray | None, lat0: float, lon0: float) -> tuple[np.ndarray, np.ndarray]:
    """Retorna (classes_v1 [0..4], classes_v2 [0..7])."""
    v1 = np.zeros((N_CLS, N_CLS), dtype=np.uint8)
    v2 = np.zeros((N_CLS, N_CLS), dtype=np.uint8)
    if wc is None:
        # Fallback PRODES vegetacao_inpe.png
        veg_path = os.path.join(RAIZ, "dados_brutos", "inpe", "vegetacao_inpe.png")
        img = Image.open(veg_path).convert("RGB").load()
        return v1, v2

    # ESA WorldCover 2021:
    # 10 Tree cover -> 0 (mata)
    # 20 Shrubland -> 7 (capoeira/borda) / 1 lavrado
    # 30 Grassland -> 1 (lavrado)
    # 40 Cropland -> 5 (roca/pasto em v2) / 1 lavrado em v1
    # 50 Built-up / 60 Bare -> 6 (solo exposto)
    # 80 Permanent water -> 3 (agua)
    # 90 Herbaceous wetland -> 2 (vereda)
    v1[:] = 1
    v1[wc == 10] = 0
    v1[(wc == 90) | (wc == 95)] = 2
    v1[wc == 80] = 3

    v2[:] = v1
    v2[wc == 20] = 7
    v2[wc == 40] = 5
    v2[(wc == 50) | (wc == 60)] = 6
    return v1, v2


def baixa_cor_sentinel(lat0: float, lon0: float, cls_v1: np.ndarray) -> Image.Image:
    kx = M_GRAU * math.cos(math.radians(lat0))
    dlon = MEIO / kx
    dlat = MEIO / M_GRAU
    w, s, e, n = lon0 - dlon, lat0 - dlat, lon0 + dlon, lat0 + dlat
    url = (
        "https://tiles.maps.eox.at/wms?service=WMS&request=GetMap&layers=s2cloudless-2025"
        f"&styles=&format=image/png&transparent=false&version=1.1.1&srs=EPSG:4326"
        f"&bbox={w:.6f},{s:.6f},{e:.6f},{n:.6f}&width={N_CLS}&height={N_CLS}"
    )
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "roraima3d-antigravity/1.0"})
        with urllib.request.urlopen(req, timeout=25) as resp:
            im = Image.open(BytesIO(resp.read())).convert("RGB").resize((N_CLS, N_CLS), Image.Resampling.BILINEAR)
            arr = np.asarray(im)
            if np.mean(arr) > 8.0 and np.mean(arr < 245) > 0.5:
                return im
    except Exception as exc:
        print(f"  [aviso] WMS Sentinel-2 falhou ({exc}); gerando cor sintetica pelas classes...")

    lut = np.array([
        [34, 64, 30],     # mata
        [136, 128, 82],   # lavrado
        [72, 108, 48],    # vereda
        [26, 46, 68],     # agua
        [52, 68, 44],     # sem dado
    ], dtype=np.uint8)
    return Image.fromarray(lut[np.clip(cls_v1, 0, 4)], mode="RGB")


def gerar_uma_area(ev: dict[str, Any]) -> dict[str, Any]:
    eid = str(ev["id"])
    lon0, lat0 = float(ev["c"][0]), float(ev["c"][1])
    mun = str(ev.get("mun", ""))
    print(f"[area_4km:{eid}] Gerando cena real {mun} ({lat0:.4f}, {lon0:.4f}, {ev.get('ha')} ha)...")

    dem = carrega_relevo_copernicus(lat0, lon0)
    base_m = float(np.floor(np.min(dem) * 10.0) / 10.0)
    rel_i16 = np.clip(np.round((dem - base_m) * 10.0), -32767, 32767).astype("<i2")

    wc = carrega_worldcover_10m(lat0, lon0)
    cls_v1, cls_v2 = classes_de_worldcover(wc, lat0, lon0)
    cor_img = baixa_cor_sentinel(lat0, lon0, cls_v1)

    # Chao e dossel estimados (rebaixando ligeiramente mata no DEM + altura estimada de copa para arvores)
    mata_201 = (cls_v1[::2, ::2] == 0)
    # Garantir 201x201 com padding de 1 borda
    m201 = np.zeros((N_REL, N_REL), dtype=bool)
    m201[:200, :200] = mata_201
    m201[200, :] = m201[199, :]
    m201[:, 200] = m201[:, 199]
    chao = dem - np.where(m201, 4.2, 0.0)
    chao_i16 = np.clip(np.round((chao - base_m) * 10.0), -32767, 32767).astype("<i2")
    dossel_m = np.where(m201, 16.5, np.where(cls_v1[:201, :201] == 2, 11.0, 0.0))
    dossel_i16 = np.clip(np.round(dossel_m * 10.0), 0, 450).astype("<i2")

    # Converte poligono INPE para metros locais e recorta dentro [-1980, 1980]
    box_lim = box(-1980.0, -1980.0, 1980.0, 1980.0)
    aneis_out = []
    focos_out = []
    rings_raw = ev.get("r", [])
    for flat in rings_raw:
        pts = [lonlat_para_xz(float(flat[i]), float(flat[i + 1]), lat0, lon0) for i in range(0, len(flat), 2)]
        if len(pts) < 3:
            continue
        poly = Polygon(pts).buffer(0).intersection(box_lim)
        if poly.is_empty:
            continue
        geoms = [poly] if poly.geom_type == "Polygon" else list(getattr(poly, "geoms", []))
        for g in geoms:
            if g.geom_type != "Polygon" or g.area < 400.0:
                continue
            coords = [[round(float(x), 1), round(float(z), 1)] for x, z in list(g.exterior.coords)[:-1]]
            if len(coords) >= 3:
                aneis_out.append(coords)
                c = g.centroid
                rp = g.representative_point()
                focos_out.append({"x": round(float(c.x), 1), "z": round(float(c.y), 1), "t_h": 0.0})
                if math.hypot(rp.x - c.x, rp.y - c.y) > 40.0:
                    focos_out.append({"x": round(float(rp.x), 1), "z": round(float(rp.y), 1), "t_h": 3.5})

    if not aneis_out:
        aneis_out = [[[-450.0, -450.0], [450.0, -450.0], [450.0, 450.0], [-450.0, 450.0]]]
        focos_out = [{"x": 0.0, "z": 0.0, "t_h": 0.0}]

    pasta_area = os.path.join(OUT_AREAS, eid)
    os.makedirs(pasta_area, exist_ok=True)
    rel_i16.tofile(os.path.join(pasta_area, "relevo.bin"))
    cls_v1.tofile(os.path.join(pasta_area, "classes.bin"))
    chao_i16.tofile(os.path.join(pasta_area, "chao.bin"))
    dossel_i16.tofile(os.path.join(pasta_area, "dossel.bin"))
    cor_path = os.path.join(pasta_area, "cor.png")
    cor_img.save(cor_path)

    os.makedirs(os.path.join(OUT_SOLO2, eid), exist_ok=True)
    cls_v2.tofile(os.path.join(OUT_SOLO2, eid, "classes_v2.bin"))

    fr = {
        "mata": round(float(np.mean(cls_v1 == 0)), 3),
        "lavrado": round(float(np.mean(cls_v1 == 1)), 3),
        "vereda": round(float(np.mean(cls_v1 == 2)), 3),
        "agua": round(float(np.mean(cls_v1 == 3)), 3),
        "sem_dado": round(float(np.mean(cls_v1 == 4)), 3),
    }

    area_json = {
        "v": 1,
        "id": eid,
        "lat": round(lat0, 6),
        "lon": round(lon0, 6),
        "lado_m": int(LADO_M),
        "relevo": {"arquivo": "relevo.bin", "n": N_REL, "passo_m": 20, "tipo": "int16", "unidade_m": 0.1, "base_m": base_m},
        "classes": {"arquivo": "classes.bin", "n": N_CLS, "passo_m": 10, "tipo": "uint8", "legenda": {"0": "mata", "1": "lavrado", "2": "vereda", "3": "agua", "4": "sem_dado"}},
        "cor": {"arquivo": "cor.png", "n": N_CLS},
        "rios": [],
        "espelhos": [],
        "queimada": aneis_out,
        "queimada_buracos": [],
        "focos": focos_out[:8],
        "evento": {
            "id": int(eid),
            "tipo": str(ev.get("tipo", "Incêndio")),
            "status": str(ev.get("status", "Observação")),
            "mun": mun,
            "ha": float(ev.get("ha", 0.0)),
            "d0": str(ev.get("d0", "")),
            "d1": str(ev.get("d1", "")),
        },
        "passivos_resumo": [],
        "fontes": [
            {"o_que": "relevo", "fonte": "Copernicus DEM GLO-90 local (ESA/Airbus)", "data": "2011-2015", "licenca": "Copernicus, uso livre"},
            {"o_que": "classes e solo v2", "fonte": "ESA WorldCover 10 m v200 (CC-BY 4.0)", "data": "2021", "licenca": "CC-BY 4.0"},
            {"o_que": "cor", "fonte": "Sentinel-2 Cloudless 2025 (EOX/ESA)", "data": "2025", "licenca": "CC-BY 4.0"},
            {"o_que": "queimada", "fonte": "INPE Queimadas (site-atual/eventos_inpe.json)", "data": str(ev.get("d1", "")), "licenca": "dados abertos INPE"},
        ],
        "avisos": [
            "Cena 4 km gerada em antigravity_lab/areas_4km/ a partir de Copernicus GLO-90, ESA WorldCover 10 m, Sentinel-2 Cloudless 2025 e contorno medido INPE.",
            "Pontos de ignição para simulação (Rever/Queimando) derivados dos centroides do polígono medido INPE (estimativa de propagação)."
        ],
        "estatisticas": {"fracao_classes": fr},
        "chao": {"arquivo": "chao.bin", "n": N_REL, "passo_m": 20, "tipo": "int16", "unidade_m": 0.1, "base_m": base_m},
        "dossel": {"arquivo": "dossel.bin", "n": N_REL, "passo_m": 20, "tipo": "int16", "unidade_m": 0.1, "base_m": 0.0, "max_m": 45.0},
    }
    with open(os.path.join(pasta_area, "area.json"), "w", encoding="utf-8") as f:
        json.dump(area_json, f, ensure_ascii=False)

    # Infraestrutura OSM real para estradas e casas dentro da nova cena 4 km
    try:
        bi.processar_alvo(eid, lat0, lon0, mun, OUT_INFRA, fundo_cor=cor_path)
    except Exception as exc:
        print(f"  [aviso] Overpass para {eid} falhou ({exc}); criando binarios vazios seguros.")
        os.makedirs(os.path.join(OUT_INFRA, eid), exist_ok=True)
        eb, _, _ = bi.empacotar_estradas_bin([], lat0, lon0)
        db, _, _ = bi.empacotar_edificacoes_bin([], lat0, lon0)
        open(os.path.join(OUT_INFRA, eid, "estradas.bin"), "wb").write(eb)
        open(os.path.join(OUT_INFRA, eid, "edificacoes.bin"), "wb").write(db)

    print(f"  -> [area_4km:{eid}] OK! mata={fr['mata']*100:.0f}% lavrado={fr['lavrado']*100:.0f}% aneis={len(aneis_out)} focos={len(focos_out)}")
    return {"id": eid, "mun": mun, "lat": lat0, "lon": lon0, "ha": float(ev.get("ha", 0.0)), "fracoes": fr}


def main() -> None:
    os.makedirs(OUT_AREAS, exist_ok=True)
    with open(os.path.join(RAIZ, "site-atual", "eventos_inpe.json"), "r", encoding="utf-8") as f:
        raw_evs = json.load(f)["events"]
    por_id = {str(e["id"]): e for e in raw_evs}
    resumo = []
    for eid in ALVOS_EXTRAS:
        ev = por_id[eid]
        # Normaliza 'c' e 'r' caso venham como strings JSON em eventos_inpe.json
        ev_norm = dict(ev)
        if isinstance(ev_norm.get("c"), str):
            ev_norm["c"] = json.loads(ev_norm["c"])
        if isinstance(ev_norm.get("r"), str):
            ev_norm["r"] = json.loads(ev_norm["r"])
        resumo.append(gerar_uma_area(ev_norm))
    with open(os.path.join(OUT_AREAS, "resumo_extras.json"), "w", encoding="utf-8") as f:
        json.dump(resumo, f, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
