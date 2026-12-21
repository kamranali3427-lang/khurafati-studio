# Khurafati Studio

Free AI video, image and voice studio that runs in the browser. Installable on a phone as an app (PWA).

- Text to video and image to video (free Hugging Face Spaces)
- Camera moves, text to image, characters, takes
- Voice lab: effects, plus ElevenLabs text to speech, voice changer and sound effects
- Add an ElevenLabs voice onto a video take

## Use it

Open the GitHub Pages link of this repo in Chrome. On a phone, use the Install bar or the Chrome menu > Install app.

API keys (ElevenLabs, Hugging Face) are typed into the app and stay only in your own browser (localStorage). Nothing is stored in this repo.

## Notes

- ElevenLabs free plan: 10,000 credits per month, non-commercial use, attribution required.
- Voice on video is recorded in real time, so a 10 second clip takes about 10 seconds.
- The MP3 encoder (lamejs) is loaded from jsDelivr.
