# `@rastrata/plugin-ramp`

Official MIT-licensed Ramp connector built on `@gantstreet/rastrata-plugin-sdk`.

## What it imports

- Settled (`CLEARED`) Ramp corporate card charges and refunds via `GET https://api.ramp.com/developer/v1/transactions`
- Cardholder memos, merchant descriptors, and Ramp spend categories
- Attached receipts and OCR line items via `GET https://api.ramp.com/developer/v1/receipts?include_ocr_data=true`, archived into Rastrata's content-addressed evidence store (`X-Upload-For: evidence`) so every receipt flows automatically onto the posted journal entry and year-end Accountant Pack (`workpapers.csv` + `evidence.csv`).

## Setup (read-only)

1. In Ramp, open **Company -> Settings -> Developers** and create a Developer App with read-only scopes (`transactions:read`, `receipts:read`, `business:read`).
2. Install the plugin into your Rastrata book and bind the Ramp card account:

```bash
rastrata plugin install ramp
export RASTRATA_PLUGIN_RAMP_KEY="ramp_id_...:ramp_sec_..."
rastrata plugin sync ramp --dry-run
rastrata plugin sync ramp
```

Both `client_id:client_secret` (exchanged automatically via `POST /developer/v1/token` using OAuth 2.0 Client Credentials) and a direct Bearer OAuth access token are supported.
