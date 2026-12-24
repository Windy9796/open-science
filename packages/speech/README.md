# @aipoch/speech

Shared speech synthesis for Node hosts. `@aipoch/speech/contracts` is safe for browser use.
The root exports the HTTP synthesizer, stable voice identity and WAV codecs. An instance binds
one voice to a task. Supply a host-approved `fetch` and abort signal, and keep credentials in
the owning process. The audio result is mono PCM; channel conversion happens in the codec.

`@aipoch/speech/kokoro` is for isolated inference workers. The owner provides an installed
model directory and a fresh runtime directory, serializes requests per instance, and drains
native work before shutdown. Importing the package does not install models or start workers.
The host retains ownership of downloads, model leases, playback, subtitles and task lifetime.

## MiniMax synchronous T2A

The [China](https://platform.minimax.cn/docs/api-reference/speech-t2a-http.md) and
[global](https://platform.minimax.io/docs/api-reference/speech-t2a-http.md) OpenAPI specifications
list `POST /v1/t2a_v2` on `api.minimax.cn` and `api.minimax.io` respectively. Both list
`speech-2.8-hd` and `speech-2.8-turbo` and use a bearer API key without a `GroupId` parameter.
The presets are a subset of each speech catalog. Do not derive the URL from a chat or image
provider, or retry on another host: this could send credentials and narration to a different
region or bill the same text twice.

## Beijing streaming presets

- [Bailian](https://help.aliyun.com/zh/model-studio/qwen-audio-tts-http-api) uses the selected
  Beijing, Singapore, or Frankfurt workspace endpoint and bearer key. Qwen Audio 3.1 Flash is
  available in all three configured regions; Plus is only listed for Beijing and Singapore. Only
  `output.finish_reason: stop` completes the request, not a sentence boundary. Ignore audio URLs.
- [Volcengine](https://docs.volcengine.com/docs/doubao-voice/seed-tts-3-0-http-streaming?lang=zh)
  uses a Doubao Speech API key and a voice-specific path for Seed TTS 3.0. Require a successful
  `final` JSONL event. Never reuse an Ark model key or endpoint implicitly.

Both adapters decode ordered base64 chunks as mono 24 kHz PCM16. Only the complete sample is
returned to previews or film generation. This does not enable streaming playback or expose a new
CLI/MCP operation. The user configures credentials and explicitly selects a voice in Settings.

## Local answer voices (development validation)

The English v2 bundle stays usable on the same platform. The v3 catalog downloads the five
Kokoro v1.0 voice tensors and offline pronunciation data together. The host checks immutable CDN
objects first, then the pinned Hugging Face source, validating both size and SHA-256. The
English-only `kokoro-js` front end remains the film default. Other answer voices use the same
ONNX weights with a language-specific front end and a single style row per phoneme block.
They stay out of the packaged voice picker until human listening and platform validation.

Data sources (exact revisions, filenames and checksums are in `src/runtime-assets.json`):

- `onnx-community/Kokoro-82M-v1.0-ONNX`: model and five voice tensors.
- `csukuangfj/kokoro-multi-lang-v1_0`: Mandarin word/character pronunciations; include LICENSE.
- `ExNihilus/mecab-ipadic-utf8`: Japanese readings; include COPYING and NOTICE.md. Select the
  lowest-cost entry for a matching surface, not full contextual morphological analysis.
- `smile-forge/kokoro-lexicons-fr-de`: French pronunciation dictionary (CC0-1.0). Unknown
  words fail explicitly. Spanish uses spelling and stress rules. Mixed text, names, numbers
  and abbreviations require listening tests; these front ends do not translate the answer.
