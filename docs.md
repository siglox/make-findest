# Findest

Findest reads your email attachments and documents with AI, renames them (type,
sender, date) and files them in Google Drive, OneDrive or Dropbox.

## Connect

Create an API key in [Findest](https://app.findest.site) under
**Integrations → API keys** and paste it into the connection. It starts with
`fk_live_` and is shown only once.

## Modules

- **Watch Archived Documents**: a document was filed in your cloud.
- **Watch Documents Needing Attention**: no rule matched, it failed, it hit the
  plan limit or it waits for review.
- **Archive a File**: send a file (up to 25 MB) to be classified and filed.
- **Get a Document**: one document by its ID.
- **List Documents**: your latest documents, optionally by status.
