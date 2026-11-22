Step 29.32G — targeted frontend update based on Step 29.32F.
- Singles tournament Dashboard cards show only the registered player, not a nonexistent partner/TBD.
- Admin tournament Edit links refresh when the authorization lookup completes.
- Tournament management page refreshes after loading tournament records and selecting editTournamentId from the URL.
- No changes to backend, registration records, tournament IDs, or score logic.
- Super Admin must sign in through Admin Login; tournament format changes use the existing authenticated Update Tournament endpoint.
- Build/browser verification is still required before production.
