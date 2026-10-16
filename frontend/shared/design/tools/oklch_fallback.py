"""Gera colors.fallback.css: valores em hex para os tokens de cor em oklch().

Navegadores sem suporte a oklch() (Chrome < 111, Safari < 15.4, WebViews antigas de Android) ignoram a cor
e a pagina fica sem estilo. O arquivo gerado so vale nesses navegadores (@supports not).

Uso (a partir de frontend/):  python shared/design/tools/oklch_fallback.py
"""
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "tokens" / "colors.css"
TARGET = ROOT / "tokens" / "colors.fallback.css"

TOKEN = re.compile(r"(--[\w-]+)\s*:\s*oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*/\s*([\d.]+%?))?\s*\)")


def oklch_to_hex(lightness: float, chroma: float, hue_deg: float) -> str:
    h = math.radians(hue_deg)
    a, b = chroma * math.cos(h), chroma * math.sin(h)
    l_ = lightness + 0.3963377774 * a + 0.2158037573 * b
    m_ = lightness - 0.1055613458 * a - 0.0638541728 * b
    s_ = lightness - 0.0894841775 * a - 1.2914855480 * b
    l3, m3, s3 = l_ ** 3, m_ ** 3, s_ ** 3
    r = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3
    g = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3
    bl = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3

    def gamma(c: float) -> int:
        c = min(1.0, max(0.0, c))
        c = 12.92 * c if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055
        return round(c * 255)

    return "#{:02x}{:02x}{:02x}".format(gamma(r), gamma(g), gamma(bl))


def main() -> int:
    css = SOURCE.read_text(encoding="utf-8")
    lines = []
    for name, l, c, h, alpha in TOKEN.findall(css):
        if alpha:
            continue  # cores com transparencia ficam sem reserva
        lines.append(f"  {name}: {oklch_to_hex(float(l), float(c), float(h))};")
    body = "\n".join(lines)
    TARGET.write_text(
        "/* GERADO por tools/oklch_fallback.py. Nao edite. Vale so em navegadores sem suporte a oklch(). */\n"
        "@supports not (color: oklch(0.5 0.1 100)) {\n  :root {\n" + body.replace("\n  ", "\n    ").replace("  --", "    --", 1)
        + "\n  }\n}\n",
        encoding="utf-8",
    )
    print(f"{len(lines)} tokens -> {TARGET}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
