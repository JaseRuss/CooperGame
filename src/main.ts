import './style.css';
import { Game } from './core/Game';
import { PrisonGame } from './prison/PrisonGame';
import { JailbreakGame } from './siege/JailbreakGame';
import { JungleGame } from './jungle/JungleGame';
import { MoonGame } from './moon/MoonGame';
import { TrenchGame } from './trench/TrenchGame';
import { TownGame } from './town/TownGame';
import { CHRISTMAS } from './core/season';
import { PRISON, JAILBREAK, JUNGLE, MOON, TRENCH, TOWN } from './core/config';

const app = document.querySelector<HTMLDivElement>('#app')!;
app.style.position = 'relative';
// The tab's little tank wears a Santa hat too.
if (CHRISTMAS) document.querySelector<HTMLLinkElement>('link[rel=icon]')!.href = `${import.meta.env.BASE_URL}favicon-christmas.svg`;
if (PRISON) new PrisonGame(app);
else if (JAILBREAK) new JailbreakGame(app);
else if (JUNGLE) new JungleGame(app);
else if (MOON) new MoonGame(app);
else if (TRENCH) new TrenchGame(app);
else if (TOWN) new TownGame(app);
else new Game(app);
