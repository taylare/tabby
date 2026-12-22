"""Turns the raw text of a receipt into items and extra charges. All money is in cents."""
import re

# A price at the end of a line, e.g. "$12.50", "12,50" or "-3.00"
PRICE_AT_END = re.compile(r"(-?)\s*\$?\s*(-?)(\d{1,5})[.,](\d{2})\s*[A-Z*]?$")
# A leading quantity, e.g. "2 x Flat White" or "2 Flat White"
QUANTITY = re.compile(r"^(\d{1,2})(?:\s*[xX@]\s*|\s+)(?=\D)")
# Lines that carry a price but are not something a person ordered
IGNORED = re.compile(
    r"\b(sub\s*-?total|total|gst|tax invoice|change|cash|eftpos|visa|mastercard|amex|card|"
    r"tendered|balance|amount|paid|rounding|includes)\b",
    re.IGNORECASE,
)
# Charges shared by the whole table, split in proportion to what each person ordered
SHARED_CHARGE = re.compile(r"\b(surcharge|service|tip|gratuity|discount|delivery)\b", re.IGNORECASE)
TOTAL_LINE = re.compile(r"^\W*(grand\s+)?total\b", re.IGNORECASE)


def parse_receipt(text):
    """Return {"items": [...], "extras_cents": int, "total_cents": int or None}."""
    items = []
    extras_cents = 0
    total_cents = None

    for raw_line in text.splitlines():
        line = raw_line.strip()
        price_match = PRICE_AT_END.search(line)
        if not price_match:
            continue

        sign_before, sign_after, dollars, cents = price_match.groups()
        price_cents = int(dollars) * 100 + int(cents)
        if sign_before or sign_after:
            price_cents = -price_cents
        label = line[: price_match.start()].strip(" .:-$\t")

        if TOTAL_LINE.search(label):
            total_cents = price_cents
        elif SHARED_CHARGE.search(label):
            # A discount is often printed without its minus sign
            if "discount" in label.lower():
                price_cents = -abs(price_cents)
            extras_cents += price_cents
        elif label and not IGNORED.search(label) and price_cents > 0:
            quantity = 1
            quantity_match = QUANTITY.match(label)
            if quantity_match and int(quantity_match.group(1)) > 0:
                quantity = int(quantity_match.group(1))
                label = label[quantity_match.end() :]
            # One row per unit, so two coffees can be claimed by two people
            each_cents, leftover = divmod(price_cents, quantity)
            for unit in range(quantity):
                items.append({"name": label[:60], "cents": each_cents + (1 if unit < leftover else 0)})

    return {"items": items, "extras_cents": extras_cents, "total_cents": total_cents}
