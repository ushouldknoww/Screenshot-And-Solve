<h1><img src="icons/128.png" width="40" alt="" align="top"> MusicMatch</h1>

A Chrome extension that answers the question you select on a page. Draw a box around it, and the AI model of your choice reads the screenshot and replies right there.

Despite the name, it has nothing to do with music.

<img src="docs/usage.png" width="640" alt="Top: a box drawn around a quiz question. Bottom: the answer, shown next to the question.">

## Features

- **Works on what you see.** It reads a screenshot, so text inside images, diagrams and formulas counts too.
- **Nine providers.** Use your own API key, or a model running on your own computer.
- **Nothing in between.** Requests go straight from your browser to the provider. There is no other server, account or tracking.
- **Works in awkward places.** Embedded pages, modal dialogs and full-screen content are supported.
- **Adjustable.** Choose the text color, the selection color and one of nine positions for the answer.
- **Plain JavaScript.** No dependencies and no build step.

## Install

You need Chrome 116 or later.

1. Download this repository (**Code → Download ZIP**) and unzip it, or clone it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder that contains `manifest.json`.

The settings page opens by itself. Pick a provider, paste your API key and click **Verify and save**.

To update, replace the files in the same folder and click the reload icon in `chrome://extensions`. Your settings are kept.

## Use

1. Press <kbd>Ctrl</kbd>+<kbd>B</kbd> (<kbd>⌘</kbd>+<kbd>B</kbd> on a Mac), or click the extension icon.
2. Drag over the question.
3. Read the answer. You can drag it anywhere on the page.

<kbd>Esc</kbd> cancels the selection, stops a pending request or closes the answer.

> [!NOTE]
> While the extension is on, this shortcut replaces "bold" in editors such as Google Docs. You can change it in `chrome://extensions/shortcuts`.

## Providers

| Provider | Where to get a key |
| --- | --- |
| Anthropic | [Claude Console](https://platform.claude.com/settings/keys) |
| Google Gemini | [Google AI Studio](https://aistudio.google.com/app/apikey) |
| OpenAI | [OpenAI Platform](https://platform.openai.com/api-keys) |
| DeepSeek | [DeepSeek Platform](https://platform.deepseek.com/api_keys) |
| Mistral | [Mistral Console](https://console.mistral.ai/api-keys) |
| xAI Grok | [xAI Console](https://console.x.ai) |
| Hugging Face | [Access tokens](https://huggingface.co/settings/tokens) |
| OpenRouter | [OpenRouter keys](https://openrouter.ai/keys) |
| Unsloth | Your own server ([guide](https://unsloth.ai/docs/basics/api)) |

The provider bills you for what you use. The model must be able to read images: the list in the settings leaves out the ones known not to.

The Unsloth option also accepts other servers with an OpenAI-compatible API, such as Ollama, llama.cpp and vLLM. If yours does not use a key, type any text in the key field.

<img src="docs/settings.png" width="480" alt="Settings page with the list of providers, the API key and model fields, and the appearance options.">

## Privacy

- **Each question sends two images** to the provider you chose: the visible part of the page and the area you selected. Do not use it on pages with private information that you would not share with that provider.
- **Nothing is captured in the background.** A screenshot is taken only after you select an area.
- **API keys stay on your computer**, in Chrome's local extension storage. They are not encrypted, and web pages cannot read them.
- The settings page loads the provider logos from Google's favicon service.

### Permissions

| Permission | Why |
| --- | --- |
| `activeTab`, `scripting` | Show the selection and take the screenshot, only on the tab where you start it |
| `storage` | Save your settings |
| Provider addresses | Send requests to the providers listed above, and load their logos |
| Other sites (optional) | Requested only if you add your own server, and only for its address |

## Limits

- Answers can be wrong. Check anything that matters.
- Chrome does not allow extensions on `chrome://` pages or the Chrome Web Store.
- Over full-screen embedded content, the page is blocked while the answer is open. Click outside the answer to close it.
- It is meant for study and practice. Do not use it in exams or graded tests that forbid outside help.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| The shortcut does nothing | Another extension may be using it. Assign it in `chrome://extensions/shortcuts` |
| A red `!` appears on the icon | Chrome does not allow extensions on that page |
| "This model cannot read images" | Choose another model in the settings |
| "Server unreachable" | Check that your server is running and that the address is right |

## Project structure

```
manifest.json    Permissions, shortcut and icons
background.js    Screenshot, cropping and request to the model
content.js       Selection box and answer on the page
providers.js     One entry per provider: models, request and response
settings.js      Reading and saving the settings
options/         Settings page
```

To add a provider that uses the Chat Completions format, copy the `mistral` entry in `providers.js` and add its address to `host_permissions` in `manifest.json`.

## Credits

The settings page uses [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk), under the [SIL Open Font License](options/fonts/LICENSE.txt). Provider names and logos belong to their owners.
