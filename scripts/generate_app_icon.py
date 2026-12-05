"""Sanda View 앱 아이콘(1024x1024)을 그리는 스크립트입니다.

디자인: 강조색(#2F66B8)으로 꽉 찬 둥근 네모 창 안에
흰색 창 테두리와 산/태양 픽토그램을 넣습니다.

실행: python scripts/generate_app_icon.py
이후: npm run tauri -- icon assets/app-icon-1024.png
"""

from pathlib import Path

from PIL import Image, ImageDraw

SIZE = 1024
ACCENT = (47, 102, 184, 255)  # CSS --accent (#2F66B8)
WHITE = (255, 255, 255, 255)
BACK_MOUNTAIN = (168, 200, 242, 255)

OUTPUT_PATH = Path(__file__).resolve().parent.parent / "assets" / "app-icon-1024.png"


def main() -> None:
    image = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    # 강조색 둥근 네모 바탕
    draw.rounded_rectangle([56, 56, 968, 968], radius=200, fill=ACCENT)

    # 창 내부: 반투명 흰색 채우기
    window = [232, 232, 792, 792]
    overlay = Image.new("RGBA", image.size, (0, 0, 0, 0))
    overlay_draw = ImageDraw.Draw(overlay)
    overlay_draw.rounded_rectangle(window, radius=48, fill=(255, 255, 255, 30))
    image = Image.alpha_composite(image, overlay)
    draw = ImageDraw.Draw(image)

    # 창 헤더 구분선
    draw.line([(232, 352), (792, 352)], fill=WHITE, width=36)

    # 태양
    draw.ellipse([608, 378, 712, 482], fill=WHITE)

    # 산 두 겹 (먼 산, 가까운 산) - 창 안쪽 영역(260~764)에 맞춰 그립니다.
    draw.polygon(
        [(260, 764), (430, 490), (570, 655), (665, 545), (764, 700), (764, 764)],
        fill=BACK_MOUNTAIN,
    )
    draw.polygon(
        [(260, 764), (385, 585), (525, 735), (645, 625), (764, 764)],
        fill=WHITE,
    )

    # 산을 그린 뒤 창 테두리를 다시 그려 경계를 정리합니다.
    draw.rounded_rectangle(window, radius=48, outline=WHITE, width=54)

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    image.save(OUTPUT_PATH, optimize=True)
    print(f"Saved: {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
