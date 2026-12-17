---
"web": patch
---

The admin UI now uses the shared PP UI kit (`@pp-techs/bb-ui`) instead of its own copies of the shadcn components. Look and behaviour stay the same; toasts now come from `sonner` and dark mode from `next-themes` (the saved light, dark or system choice is kept). Installing and building needs a GitHub token with `read:packages` (`GITHUB_PACKAGES_TOKEN`).
