# Source transcripts and subtitles

Episodes: Hacker Public Radio hpr4596–hpr4600, published 16–20 March 2026.

Retrieved: 18 October 2026. Each `.txt` and `.srt` is the unmodified file linked by its official episode page at `https://hackerpublicradio.org/eps/hprNNNN/index.html`, via the source's `hub.hackerpublicradio.org/ccdn.php` download redirect. The episode intro identifies the licence as CC BY-SA; the archive's original media credits retain the CC BY-SA 4.0 link. Credit the episode's named host and Hacker Public Radio when reusing.

The English files are publisher transcripts. Each matching .zh.srt is a Chinese translation with the same cue boundaries. The five pairs contain 2,523 cues per language. No new word-by-word listening review is claimed. The player loads the same-origin captions on request. The transcript panel loads its own text on opening. No listener audio is sent to a transcription service.

## Audio captions

Use the single CC menu in the sound section to switch captions off, choose either language or display Chinese and English together. The menu follows the current audio while you scroll. Two German single-word recordings by Jeuwre have timed bilingual glosses (CC BY-SA 4.0). The Washington Post March, performed on piano by Gnissah, has 12 descriptive cues (CC BY-SA 3.0). These short paired cues live in app/data/media-alternatives.ts. The recording sources, authors, licences and adaptation details are in Credits on each card.

## Publisher streams

The 23 pairs named `<recording-id>.zh.srt` and `<recording-id>.en.srt` follow the audio supplied by the publishers. The reader currently uses 21 pairs with publisher streams. The two pairs for radio-nuevo-mundo-2026-03-20 and sbs-culture-360-cat-2026-03-22 remain as historical files. Their cards link to the source and show bilingual summaries without a player. Timecodes are specific to the version heard during preparation. Later edits or regional ad inserts can change the timing.

The site owner confirmed permission to publish the translations. The new captions were prepared from the recordings with local speech recognition and translation assistance, followed by editing and checks. They may contain errors in speech, names, dialects or timing. They are separate from the publishers’ descriptions and do not carry the software licence. A copy of this repository does not confer permission to republish the programmes or caption files.

Offline tools included Whisper, SenseVoice, Omnilingual ASR and Helsinki-NLP OPUS-MT (University of Helsinki). Translation drafts used [zh–en](https://huggingface.co/Helsinki-NLP/opus-mt-zh-en) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and [en–zh](https://huggingface.co/Helsinki-NLP/opus-mt-en-zh). No model weights are included.

## Main film narration and environmental sound

`main-film.zh/en.txt` and `.srt` include the identified narration at approximately 01:08–01:43 and broad environmental-sound descriptions across the 4:04 film. Both SRTs have the same 27 time boundaries: 13 narration cues and 14 non-speech cues. The Chinese narration was checked against the locally supplied film and the project-resident Word copy of q9adg's answer, https://www.zhihu.com/question/1990359973813830354/answer/2017843008024888056. The English narration captions are a condensed reading-speed-conscious translation. Author attribution remains in the TXT files and site source metadata. This addition does not grant a new licence over the source answer or film.

Sound review used the local film audio, waveform/silence analysis and AST AudioSet sound-event classification (MIT model; Xenova ONNX conversion). The review sampled overlapping 10-second windows every 8 seconds through the film, plus five piano-recording windows and nine terminal-recording windows. These are machine-assisted descriptions and approximate boundaries, not full human-listened SDH certification. Ambiguous labels (aircraft, thunder, rail transport in the coach terminal) were not converted into asserted sound sources. No unconfirmed song, instrument, spoken terminal message or musical score was invented for the film. Source metadata identifies the Sousa file as a piano performance; the terminal source identifies the location. Original recording/upload dates and licences remain source metadata, not audience-facing process prose.

Models, original audio, classifier results and private source-file paths are not deployed with the website. No paid transcription or third-party audio upload was used.

The film and full transcript panels remain opt-in accessibility features. Sound-card CC controls are available in ordinary reading mode. Publication descriptions and brief audio-assisted summaries are kept separately in `app/data/media-alternatives.ts`; they are not labelled as full transcripts.
