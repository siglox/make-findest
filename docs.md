# Findest

Findest reads your email attachments and documents with AI, renames them (type,
sender, date) and files them in Google Drive, OneDrive or Dropbox.

## Connect

Create an API key in [Findest](https://app.findest.site) under
**Integrations → API keys** and paste it into the connection. It starts with
`fk_live_` and is shown only once.

## Modules

- **Watch archived documents**: a document was filed in your cloud.
- **Watch documents needing attention**: no rule matched, it failed, it hit the
  plan limit or it waits for review.
- **Archive a file**: send a file (up to 25 MB) to be classified and filed.
- **Get a document**: one document by its ID.
- **Search documents**: your latest documents, optionally by status.
- **Make an API call**: any other request to the Findest API, with your connection.
