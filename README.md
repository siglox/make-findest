# Findest for Make

[Findest](https://findest.site) files your email attachments and documents in
Google Drive, OneDrive or Dropbox. This is its Make custom app.

- **Triggers:** Watch archived documents, Watch documents needing attention.
- **Actions:** Archive a file, Get a document.
- **Search:** Search documents.
- **Universal:** Make an API call.

Connect it with a Findest API key, created in [the app](https://app.findest.site)
under **Integrations → API keys**.

## Development

    npm ci
    npm run check
    npm test

## Deploying

Once, in the Make account that owns the app:

1. Create an API token (profile → API access) with the `sdk-apps:read` and
   `sdk-apps:write` scopes.
2. Add it as the `MAKE_API_TOKEN` repository secret, and your zone (for example
   `eu2.make.com`) as the `MAKE_ZONE` repository variable.

Then run the **Deploy to Make** workflow. It creates or updates the app and never
deletes anything or publishes it. The first run logs the app name Make assigned;
save it as the `MAKE_APP_NAME` variable. Request the review from Make's custom
app page when everything works.

## License

[MIT](LICENSE)
