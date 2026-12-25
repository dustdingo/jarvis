# Jarvis Alexa skill setup

1. Go to developer.amazon.com/alexa/console/ask (sign in with the Amazon account the Echos use) and click Create Skill.
2. Name: Jarvis. Locale: English (US). Type: Other > Custom. Hosting: Provision your own. Template: Start from scratch. Create.
3. Left menu: Interaction Model > JSON Editor. Paste all of alexa/interaction-model.json. Save, then Build skill.
4. Left menu: Endpoint. Choose HTTPS. Default Region:
   https://opgpxgvyacsyjdrdcoev.supabase.co/functions/v1/jarvis-alexa
   SSL certificate: "My development endpoint is a sub-domain of a domain that has a wildcard certificate from a certificate authority". Save.
5. Copy the Skill ID (top of the Endpoint page, starts with amzn1.ask.skill.) and send it to Navi. The endpoint ignores every request until that ID is stored.
6. Test tab: set "Skill testing is enabled in" to Development. Type "ask erickson smarthome who's buying lunch tomorrow".
7. Never publish or certify it. A development skill works on every Echo on this Amazon account and nobody else's.

Things to say (use "ask", because Alexa can take "tell" as sending a message):
- Alexa, open Erickson Smarthome (then say any line below on its own)
- Alexa, ask Erickson Smarthome to remind Zelda to bring her violin Tuesday
- Alexa, ask Erickson Smarthome to mark Lily as buying lunch Friday
- Alexa, ask Erickson Smarthome who's buying lunch tomorrow
- Alexa, ask Erickson Smarthome what's going on today
- Alexa, ask Erickson Smarthome to count down to Disney on February 20th
