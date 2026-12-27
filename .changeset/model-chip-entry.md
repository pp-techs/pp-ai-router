---
"web": patch
---

Fix the "Allowed models" chip input saving models you did not enter: typing `gpt-6-mini` no longer adds `gpt-6` on the way when that is a suggestion, and pasting a list keeps the text already typed.
