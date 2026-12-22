# Tabby

Photograph a receipt, send the link around the table, and everyone taps what they had.
Every phone updates live, surcharges follow what each person ordered, and no cent goes missing.

- `reader/`: Python (FastAPI, Tesseract) turns a photo into items. The photo is not saved.
- `web/`: Node (Express) runs the bill rooms, the live updates and the pages.

Anyone with a bill's link can view and change it. Bills are deleted after a week.

## Run it locally

Install Tesseract, then in one terminal:

```bash
cd reader && python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt && uvicorn main:app --port 8100
```

And in another:

```bash
cd web && npm install && npm start
```

Open http://127.0.0.1:3100

## Tests

```bash
cd reader && pytest
cd web && npm test
```
