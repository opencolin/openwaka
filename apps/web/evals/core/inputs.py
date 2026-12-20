"""Inputs for local Office sessions and the language-neutral image turn."""
import base64
import io
import json

import openpyxl
from PIL import Image, ImageDraw, ImageFont


def encoded(stream):
    return base64.b64encode(stream.getvalue()).decode("ascii")


def ledger(quarter, totals):
    book = openpyxl.Workbook()
    book.properties.title = "Fulfillment " + quarter
    book.active.title = "Dispatch"
    book.active.append(["Depot", "Units"])
    for key, units in zip(["Hill", "Lake", "Valley"], totals):
        book.active.append([key, units])
    book.create_sheet("Notes").append(["Target", 8100])
    control = book.create_sheet("Control")
    control.append(["Test", 9242])
    control.sheet_state = "hidden"
    stream = io.BytesIO()
    book.save(stream)
    return encoded(stream)


# A calendar page with a clock and a single event time.
image = Image.new("RGB", (560, 360), "white")
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((32, 36, 528, 328), radius=24, outline="#152d55", width=7)
draw.rectangle((37, 65, 523, 109), fill="#d04a39")
for x in (125, 435):
    draw.line((x, 14, x, 80), fill="#152d55", width=18)
draw.ellipse((72, 165, 172, 265), outline="#152d55", width=6)
draw.line([(122, 177), (122, 215), (153, 227)], fill="#152d55", width=6)
draw.text((205, 153), "17:45", font=ImageFont.truetype("LiberationSans-Regular.ttf", 100), fill="#152d55")
png = io.BytesIO()
image.save(png, "PNG")
print(json.dumps({"event": encoded(png), "current": ledger("2026 Q2", [157, 249, 388]),
                  "old": ledger("2026 Q1", [123, 285, 305])}))
