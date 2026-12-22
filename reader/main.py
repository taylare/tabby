"""Small service that reads a photo of a receipt. Only the Node app talks to it."""
import io

import pytesseract
from fastapi import FastAPI, HTTPException, Request
from PIL import Image, ImageOps, UnidentifiedImageError

from parser import parse_receipt

MAX_BYTES = 6 * 1024 * 1024
# Wider photos are shrunk first to keep memory low on a small server
MAX_WIDTH = 1600

app = FastAPI()


def prepare(image_bytes):
    """Straighten, greyscale and resize a photo so the text is easier to read."""
    image = Image.open(io.BytesIO(image_bytes))
    image = ImageOps.exif_transpose(image).convert("L")
    if image.width > MAX_WIDTH:
        image.thumbnail((MAX_WIDTH, MAX_WIDTH * 4))
    return ImageOps.autocontrast(image)


@app.post("/read")
async def read(request: Request):
    image_bytes = await request.body()
    if not image_bytes or len(image_bytes) > MAX_BYTES:
        raise HTTPException(413, "The photo must be under 6 MB.")
    try:
        image = prepare(image_bytes)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise HTTPException(415, "That file is not a photo we can open. Try a JPG or PNG.")
    text = pytesseract.image_to_string(image, config="--psm 6", timeout=30)
    return parse_receipt(text)
