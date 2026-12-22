# Advisor Handoff

A consultation workspace for graduate admissions advisors. Fill in a short intake template while speaking with a student, generate a handoff draft with quotes from the notes, and review and save the card for the next advisor.

The project draws on a real advising workflow involving a shared handoff form. All three cases in this demo are fictional.

## Try it locally

Requires Node.js 24 or later. There are no packages to install.

```sh
npm start
```

Open `http://127.0.0.1:4173`. You can also start with `node --env-file-if-exists=.env server.js`.

1. Open Maya Chen and select **Load example**, or write your own synthetic notes in the four template fields.
2. Select **Generate draft**. The card groups notes into confirmed details, items that need confirmation, and agreed next steps.
3. Compare each item with its source excerpt. Edit, remove, or add items, then choose **Confirm & save**.
4. Open a different case and return to Maya, or refresh the browser. The confirmed card and original notes are saved in local SQLite storage.

The offline generator groups excerpts from your actual input using simple rules. It preserves the note text. The demo binds to loopback and is intended for synthetic data.

## Use OpenAI for drafting

Copy `.env.example` to `.env`, set `OPENAI_API_KEY` and `OPENAI_MODEL` to a model your account can use with Structured Outputs, and restart. The browser sends the four synthetic note fields to OpenAI only when you check the option before generating. The server checks that every quoted excerpt appears in its named field, and uses the offline generator when the API fails or returns an unusable draft. The advisor confirms both wording and interpretation.

The [OpenAI Structured Outputs guide](https://developers.openai.com/api/docs/guides/structured-outputs) describes the response format. The evidence beside each item draws inspiration from [AI Meeting Action Extractor](https://github.com/minhal-coding/ai-meeting-action-extractor). Advisor Handoff has an original intake form, implementation, and persistence workflow.

## Tests

```sh
node --test
```

The tests use fictional notes and a simulated OpenAI response. The regular demo runs entirely on your machine with no API credentials.
