# The site's look and one vermilion accent

Scott picked one accent for all three products on 2026-12-07: vermilion, `#D2381C` light and `#FF7A5C` dark. In the same message he asked for scottmacleod.co's look across the apps, on UI SDK and shadcn/ui.

So planning-poker takes the site's colours: amber becomes vermilion, and greys, hairlines and surfaces match the site. Primary buttons (Create room, Flip cards, New round) are ink, as on the site, and the `signal` button variant is now `primary`. The accent marks the wordmark line, focus, your vote, the winning bar and who has voted. Body text uses the system font, as the site does; Space Grotesk stays for headings and the wordmark. Controls round to 8px.

Accent text in light mode uses a darker vermilion, `#BA3119`, so it keeps 4.5:1 on the tinted selected card. Fills and the wordmark keep `#D2381C`.

Supersedes the colours in ADR-0014 and ADR-0016. The components stay shadcn/ui on its UI SDK base (ADR-0015).
