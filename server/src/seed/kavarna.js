import { AUTHOR_ID } from './ztracenyDukaz.js';

// Ilustrativní příklad z Business Requests. Vlastní id ponechávají původní
// ukázku z Command List i všechna její rozehraná hraní beze změny.
const id = (suffix) => '6720a1f0c2b5a1d3e4f6' + suffix;
const createdAt = '2026-11-14T18:00:00Z';
const publishedAt = '2026-11-14T18:45:00Z';

export const story = {
  id: id('0001'),
  name: 'Ztracený důkaz',
  description: 'Detektivní příběh, ve kterém pátráte po důkazu v městské kavárně.',
  genre: 'Detektivka',
  state: 'published',
  authorId: AUTHOR_ID,
  authorName: 'Jan',
  createdAt,
  updatedAt: publishedAt,
  publishedAt,
};

const scene = (number, name, content, type, decisions = []) => ({
  id: id(number),
  storyId: story.id,
  name,
  content,
  type,
  decisions,
  createdAt,
  updatedAt: publishedAt,
});
const choice = (number, text, target) => ({ id: id(number), text, targetSceneId: id(target) });

export const scenes = [
  scene(
    '1001',
    'Příchod do kavárny',
    'Na náměstí stojí kavárna U hodin. Na dveřích visí cedule „Dnes čerstvé zákusky“. Z kapsy vytáhnete účtenku, jedinou stopu po včerejším případu.',
    'initial',
    [choice('d001', 'Vejít do kavárny', '1002'), choice('d002', 'Podívat se na hodnocení', '1003')],
  ),
  scene(
    '1002',
    'Rozhovor v kavárně',
    'Číšník pozná číslo na účtence. „Stejný krém máme i dnes,“ řekne. Když se zeptáte na dodavatele, nervózně se podívá ke dveřím do kuchyně.',
    'regular',
    [choice('d003', 'Požádat o prohlídku kuchyně', '1004'), choice('d004', 'Ochutnat nabízený zákusek', '1006')],
  ),
  scene(
    '1003',
    'Hodnocení hostů',
    'Několik hostů popisuje stejné potíže po zákusku. Na jedné fotografii je vidět etiketa se stejnou šarží, jakou máte na účtence.',
    'regular',
    [choice('d005', 'Ukázat účtenku číšníkovi', '1002'), choice('d006', 'Ověřit šarži v kuchyni', '1004')],
  ),
  scene(
    '1004',
    'Prohlídka kuchyně',
    'Vedoucí vám dovolí nahlédnout do lednice. Pod novou etiketou prosvítá původní datum spotřeby. Vedle leží další přelepená balení.',
    'regular',
    [choice('d007', 'Zdokumentovat nález a zavolat inspektorát', '1005')],
  ),
  scene(
    '1005',
    'Nahlášení na inspektorát',
    'Fotografie i účtenka potvrzují, že kavárna ignoruje datum spotřeby. Inspektorát převzal váš podnět a zahájil kontrolu. Ztracený důkaz je na světě.',
    'final',
  ),
  scene(
    '1006',
    'Otrava jídlem',
    'Večer se vám udělá zle. Sanitka vás odveze do nemocnice s otravou jídlem. Účtenka zůstala na stole v kavárně.',
    'final',
  ),
];
