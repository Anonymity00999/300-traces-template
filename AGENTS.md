# Maintenance entry point

Read MAINTENANCE.md and replication-manifest.json first. Dated documents in docs/ describe earlier iterations. Keep public deployments independent and same-origin by default. Never include credentials, audience data, private configuration, raw originals or personal exports.

Preserve the design contract, stable IDs and the bilingual reading experience. Keep operational notes out of audience copy. Preserve visible source credits. Respect intentional language differences. Check keyboard use, focus return and ordinary mode before opt-in accessibility settings.

Run node scripts/maintain.mjs --check and npm run test:release. On an intentional data change, review the source and refresh derived fields before testing. Review the staged files before updating the checksum manifest. A repository update does not itself confirm a production deployment.
