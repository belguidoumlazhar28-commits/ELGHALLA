import base64
import json
import gzip
import os
import qrcode
import time
from PIL import Image, ImageDraw, ImageFont

MAINTENANCE_LEAD = "B.BENSBAA"

try:
    import arabic_reshaper
    from bidi.algorithm import get_display
    HAS_ARABIC = True
except ImportError:
    HAS_ARABIC = False


def ar(text: str) -> str:
    if not text:
        return ""
    if HAS_ARABIC and any("\u0600" <= ch <= "\u06FF" for ch in text):
        return get_display(arabic_reshaper.reshape(text))
    return text


def get_font(size: int, bold: bool = False):
    font_paths = [
        "C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf",
        "C:/Windows/Fonts/tahoma.ttf",
        "C:/Windows/Fonts/segoeui.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for path in font_paths:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except OSError:
                continue
    return ImageFont.load_default()


def draw_default_logo(size: int = 88) -> Image.Image:
    logo = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(logo)
    d.ellipse([2, 2, size - 2, size - 2], fill=(226, 232, 240, 255), outline=(148, 163, 184, 255), width=3)
    d.ellipse([12, 12, size - 12, size - 12], fill=(15, 41, 82, 255), outline=(96, 165, 250, 255), width=2)
    f_logo = get_font(22, bold=True)
    d.text((22, 30), "GHL", font=f_logo, fill=(255, 255, 255, 255))
    return logo


def load_company_logo(logo_file: str = "logo_elghalla.png", size: int = 88) -> Image.Image:
    if logo_file and os.path.exists(logo_file):
        try:
            return Image.open(logo_file).convert("RGBA").resize((size, size), Image.Resampling.LANCZOS)
        except Exception:
            pass
    return draw_default_logo(size)


def build_qr_link(data: dict) -> str:
    viewer_url = str(data.get("viewer_url", "")).strip()
    if viewer_url:
        base = viewer_url.split("#")[0].split("?")[0]
        if not base.endswith("/"):
            base += "/"

        payload = dict(data)
        payload["inspector"] = MAINTENANCE_LEAD
        payload["report_id"] = f"R-{int(time.time())}-{os.urandom(3).hex().upper()}"
        raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        compressed = gzip.compress(raw, compresslevel=9, mtime=0)
        encoded = base64.urlsafe_b64encode(compressed).decode("ascii").rstrip("=")
        report_id = payload["report_id"]
        return f"{base}#r={report_id}.z{encoded}"

    ref = str(data.get("ref", "")).strip()
    return f"ELGHALLA|{ref}|Maintenance Manager: {MAINTENANCE_LEAD}" if ref else "ELGHALLA"


def generate_card(data: dict, output_file: str = "elghalla_am_card.png", logo_file: str = "logo_elghalla.png"):
    width = 1200
    rows_n = len(data["lines"])

    qr_link = build_qr_link(data)
    qr_obj = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=4,
        border=4,
    )
    qr_obj.add_data(qr_link)
    qr_obj.make(fit=True)
    qr_img = qr_obj.make_image(fill_color="black", back_color="white").convert("RGB")

    company_name = data.get("company", "SARL - PLASTIQUE- ELGHALLA")
    inspector_sig = f"Maintenance Manager: {MAINTENANCE_LEAD}"
    qr_y = 162
    table_y = max(445, qr_y + qr_img.height + 23)
    height = max(
        425 + rows_n * 56 + 140,
        table_y + 48 + rows_n * 54 + 24 + 60,
    )

    bg_outer = (226, 232, 240)
    card_bg = (248, 250, 252)
    navy_header = (15, 41, 82)
    slate_th = (71, 85, 105)
    row_even = (255, 255, 255)
    row_odd = (241, 245, 249)
    border_col = (186, 196, 208)
    text_main = (15, 23, 42)
    text_sub = (71, 85, 105)

    active_bg = (220, 252, 231)
    active_fg = (21, 128, 61)
    desactive_bg = (254, 226, 226)
    desactive_fg = (185, 28, 28)

    img = Image.new("RGB", (width, height), bg_outer)
    draw = ImageDraw.Draw(img)

    f_title = get_font(28, bold=True)
    f_meta = get_font(19, bold=False)
    f_th = get_font(20, bold=True)
    f_td = get_font(21, bold=False)
    f_badge = get_font(18, bold=True)
    f_sig = get_font(21, bold=True)

    draw.rounded_rectangle([28, 28, width - 28, height - 28], radius=16, fill=card_bg, outline=border_col, width=2)

    draw.rounded_rectangle([28, 28, width - 28, 152], radius=16, fill=navy_header)
    draw.rectangle([28, 114, width - 28, 152], fill=navy_header)

    logo = load_company_logo(logo_file, size=88)
    logo_box = Image.new("RGBA", (96, 96), (255, 255, 255, 255))
    logo_box.paste(logo, (4, 4), logo)
    img.paste(logo_box.convert("RGB"), (46, 42))

    text_x = 158
    draw.text((text_x, 40), f"{company_name} — MORNING INSPECTION — {MAINTENANCE_LEAD}", font=f_title, fill=(255, 255, 255))
    draw.text((text_x, 88), f"REF: {data.get('ref', '')}   |   {data.get('datetime', '')}", font=f_meta, fill=(203, 213, 225))

    qr_x = width - qr_img.width - 35
    draw.rounded_rectangle(
        [qr_x - 8, qr_y - 8, qr_x + qr_img.width + 8, qr_y + qr_img.height + 8],
        radius=10,
        fill=(255, 255, 255),
        outline=border_col,
        width=2,
    )
    img.paste(qr_img, (qr_x, qr_y))

    draw.rounded_rectangle([52, 174, qr_x - 24, 234], radius=10, fill=(226, 232, 240), outline=navy_header, width=2)
    draw.text((70, 190), inspector_sig, font=f_sig, fill=navy_header)
    draw.text((52, 256), "SCAN QR TO OPEN FULL ARABIC REPORT IN BROWSER", font=f_meta, fill=text_sub)

    ty = table_y
    draw.rectangle([52, ty, width - 52, ty + 48], fill=slate_th)
    draw.text((75, ty + 12), "LINE", font=f_th, fill=(255, 255, 255))
    draw.text((310, ty + 12), "STATUS", font=f_th, fill=(255, 255, 255))
    draw.text((540, ty + 12), "OBSERVATION", font=f_th, fill=(255, 255, 255))

    ty += 48
    for idx, item in enumerate(data["lines"]):
        st = str(item.get("status", "")).strip().upper()
        is_active = st == "ACTIVE"
        label = "ACTIVE" if is_active else "DESACTIVE"
        b_bg = active_bg if is_active else desactive_bg
        b_fg = active_fg if is_active else desactive_fg

        r_bg = row_even if idx % 2 == 0 else row_odd
        draw.rectangle([52, ty, width - 52, ty + 54], fill=r_bg, outline=border_col)

        draw.text((75, ty + 14), ar(str(item.get("line", ""))), font=f_td, fill=text_main)

        draw.rounded_rectangle([295, ty + 9, 485, ty + 45], radius=8, fill=b_bg, outline=b_fg, width=1)
        draw.text((315, ty + 15), label, font=f_badge, fill=b_fg)

        obs = str(item.get("observation", "")).strip()
        draw.text((540, ty + 14), ar(obs if obs else "-"), font=f_td, fill=desactive_fg if not is_active and obs else text_sub)
        ty += 54

    fy = ty + 24
    draw.line([52, fy, width - 52, fy], fill=border_col, width=2)
    draw.text((52, fy + 14), inspector_sig, font=f_sig, fill=navy_header)

    img.save(output_file, dpi=(150, 150))
    print(f"OK -> Generated {output_file}")
    print(f"QR Link: {qr_link}")


def main():
    json_path = "report_data.json"
    if not os.path.exists(json_path):
        raise FileNotFoundError("Missing report_data.json in current folder.")

    with open(json_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    generate_card(data, output_file="elghalla_am_card.png", logo_file="logo_elghalla.png")


if __name__ == "__main__":
    main()