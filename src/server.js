import { createApp } from './app.js';
import { CardService } from './cardService.js';
import { CmsClient } from './cmsClient.js';
import { CmsStub } from './cmsStub.js';
import { cards, cmsCards } from './data.js';

const service = new CardService(cards, new CmsClient(new CmsStub(cmsCards)));
const port = process.env.PORT ?? 3000;

createApp(service).listen(port, () => console.log(`Listening on http://localhost:${port}`));
