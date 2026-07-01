Author (github username): manayparikh1
=======================================

Project Name: CareTrack - Track today. Thrive tomorrow. 
========================================================

Why make this project??? What's my goal???:
============================================

 To help people, especially seniors understand what they are going through using various sensors from the hardware like the SpO2 oxy sensor or some other one. They will understand using a free AI called groq which will connect with a free key that they will have to generate. And do not get me wrong...this is a project that is suitable for any age because no matter how old you are issues can always occur. For instance, I could not hop on my leg when I was younger, and I thought it was nothing until several years later I woke up in the ICU because of a tumor that was found in my leg caused by a Cyst which is a blood clot and then I had 3 intensive 10 hours surgeries. This shows that not everybody even knows whats possible and whats not, so I just want to help as much as I can through my passion (making things, lol).


Whos it for?
============================================
As I mentioned above it is for elderly people, caregivers, anyone managing a chronic condition, people who want to bring real data to a doctor's appointment and younger people can also use it to because there is no harm in making yourself feel "better".

Features List
============================================

Activation & Access

Groq API key activation screen with show/hide toggle
API key validation against Groq before entry
Demo mode (no key needed — loads realistic sample data)
Lock screen on key removal
Dashboard

Wellness score gauge (0–100, computed from pain + mood + vitals)
Time-aware greeting (morning/afternoon/evening)
Recovery detection card (auto-shows when pain drops 3+ points)
4 live stat cards: Total Entries, Avg Pain (7d), Latest Temp, Latest HR
Today vs Last Week compare card
Emergency contact card with one-tap call button
Guided 4-7-8 breathing timer launcher
Weekly summary card (best day, hardest day, vs previous week)
AI wellness insight after every entry (3 sentences, typewriter effect)
3 mini trend charts: Pain, Temperature, Heart Rate
Personalized wellness tips (area-specific, changes per session)
Animated stat counters on load
Streak fire badge (🔥 at 3d, 🔥🔥 at 14d, 🔥🔥🔥 at 30d)
Daily reminder banner (shows after 6pm if no entry logged)
Confetti on entry save
Log Entry

Pain slider 0–10 with colour-coded badge
Pain location (10 body areas)
Temperature (°C)
Heart rate (bpm)
Mood (5 states with emoji)
Free-text notes
Sleep hours last night
Blood pressure (systolic / diastolic)
Blood oxygen SpO2 (%)
Activity level (4 options)
Symptom checklist — 8 symptoms: dizziness, nausea, shortness of breath, swelling, fatigue, headache, chest tightness, chills
Voice note (Web Speech API — Chrome/Edge)
Hardware live data strip (Web Bluetooth ready — shows auto readings when device connected)
History

Scrollable entry history
Filter by: All / Flagged / High Pain (≥7)
Flag individual entries for follow-up
Clear all data
Analytics

Pain body map (SVG heat overlay by frequency)
90-day pain heatmap calendar
Full pain trend chart
Full temperature trend chart
Full heart rate trend chart
Pattern & correlation analysis (pain↔temp, pain↔HR, mood↔pain, location recurrence)
Anomaly detection (pain spikes, consecutive high pain, elevated temp, high HR)
AI deep analysis — full weekly report with 4 sections
Doctor visit report (printable + copy to clipboard)
Caregiver plain-language summary (printable + copy)
Settings

View / change / remove API key
Hardware Bluetooth device connect
Emergency contact (name + phone, persisted)
Text size toggle: A / A+ / A++
Demo data generator (5 named realistic medical scenarios)
Technical

100% local — all data in localStorage, zero backend
Works offline after first load
Hardware sensor ready (addEntry() is the single data gate for future BLE devices)
No frameworks, no build step — pure HTML/CSS/JS

Privacy
========

- All uour data will stay on your devices local storage.
- Removing your api key will wipe out your access in an instant.
- Only your health metrics are sent to Groq (free api key) for Ai responses.

How to run it?
==============
1. Clone or download the repo
2. Open index.html in a browser (Chrome or Edge recommended)
3. Get a free Groq API key at console.groq.com (do not leak secret id to anyone please)
4. Enter your key on the activation screen

THATS IT. No install, no npm.

Author and License
===================

Author (github handle) : manayparikh1

MIT LICENSE for open source

Built for
===========

Hack Club Stardance Hackathon — and designed to keep being useful after the competition ends. All it needs now is HARDWARE, which may also be provided by the Stardance Hackathon team hopefully.

AI: Groq API — llama-3 3-70b-versatile
=========================

How the AI works summary
=========================

- After each entry, a prompt is built from the last 7 days of data and sent to Groq
- The AI responds with a 3-sentence personalized insight — never generic
- Deep Analysis sends the full 14-entry history with computed stats, anomalies, and correlations
- The AI Chat feature lets users ask freeform questions answered from their actual data
- All prompts are engineered to prevent diagnosis language and keep responses warm and specific using html+js mix

Acknowledgements
===================

Groq for the free AI inference API
Hack Club for running Stardance
Anyone who inspired or helped with the project


FAQ
====

- - - Is my health data safe?
Yes. It never leaves your device except when sent to Groq for AI responses (metrics only, no personal identity).

- - - Do I need to pay for anything?
No. Groq's free tier is sufficient for normal use.

- - - What if I don't have a Groq API key?
Use Demo Mode to explore all features with realistic sample data.

- - - Can I use this as a replacement for my doctor?
No. CareTrack is a tracking and insights tool only. Always consult a healthcare professional.


Smart Vital Alerts
===================

CareTrack automatically scans each entry and surfaces an alert if reading is concerning.

| Level | Example triggers |
|-------|------------------|
| 🚨 Emergency | SpO₂ < 90%, BP ≥ 180/120, chest tightness + shortness of breath together |
| ⚠️ Urgent | SpO₂ < 94%, BP ≥ 160/100, HR > 130 or < 45, fever ≥ 39.5°C |
| 💛 Notice | BP ≥ 140/90, temperature ≥ 38.5°C |

Every single alert includes clear next steps and a reminder that it is NOT A DIAGNOSIS...

Keyboard Shortcuts
====================
- Key 1 = Dashboard
- Key 2 = Log Entry
- Key 3 = History
- Key 4 = Analytics

LAST DISCLAIMER
=================
CareTrack tracks self-reported wellness data and provides general suggestions.
It is **not a medical device** and does **not** provide diagnoses or treatment.
Always consult a licensed healthcare professional for medical concerns.


SPECIAL AI Acknowledgment
==========================

CLAUDE and GITHUB COPILOT really helped me a lot beacuse they helped teach me stuff like whats an std deviation and whats 1em mean in CSS which was great and it gave me short snippets of code if I was stuck or did not know how to do it and it helped me debug and find errors that I missed and coulden't solve like the white screen which CLAUDE OPUS solved. And a special thanks to Chatgpt for giving me ideas of what sensors to use and what can work and what cannot. Overall we did a great job and I coded more than them, which I am also proud of even though they helped with debugging and terminal prompts.

![Screenshot](readmeex.png)

![Screenshot](groq.png)

____________________________________________________________________________________________________

## Acknowledgments

Built solo for **Hack Club Stardance**

- **Groq** — for blazing-fast Llama 3.3 70B inference
- **Hack Club** — for the community and the challenge
- Everyone managing their health one day at a time — this is for you

---

<div align="center">

**CareTrack** — Your health, understood.

Made with love and a lot of `localStorage`

Star this repo if it helped you!

</div>
