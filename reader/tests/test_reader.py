import io

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from main import app
from parser import parse_receipt

SAMPLE = """THE CORNER TABLE
Tax Invoice
2 x Flat White      11.00
Margherita Pizza   $24.50
Garlic Bread         9.00
Subtotal            44.50
Weekend surcharge    4.45
Discount             2.00
TOTAL              $46.95
EFTPOS              46.95
"""


def test_reads_items_extras_and_total():
    receipt = parse_receipt(SAMPLE)
    assert [item["cents"] for item in receipt["items"]] == [550, 550, 2450, 900]
    assert receipt["extras_cents"] == 245
    assert receipt["total_cents"] == 4695


def test_uneven_quantity_keeps_every_cent():
    receipt = parse_receipt("3 Dumplings 10.00")
    assert sum(item["cents"] for item in receipt["items"]) == 1000


def test_reads_a_picture_of_a_receipt():
    picture = Image.new("RGB", (900, 260), "white")
    draw = ImageDraw.Draw(picture)
    font = ImageFont.load_default(size=40)
    for row, line in enumerate(["Margherita Pizza   24.50", "Garlic Bread        9.00", "TOTAL              33.50"]):
        draw.text((40, 30 + row * 70), line, fill="black", font=font)
    buffer = io.BytesIO()
    picture.save(buffer, "PNG")

    response = TestClient(app).post("/read", content=buffer.getvalue())

    assert response.status_code == 200
    assert response.json()["total_cents"] == 3350
    assert len(response.json()["items"]) == 2


def test_refuses_a_file_that_is_not_a_photo():
    assert TestClient(app).post("/read", content=b"hello").status_code == 415


def test_quantity_without_spaces():
    receipt = parse_receipt("2xFlat White 11.00")
    assert receipt["items"] == [{"name": "Flat White", "cents": 550}] * 2
