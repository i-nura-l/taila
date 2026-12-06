// Numbers shown on the front page (re-checked 6 Dec 2026) and the About page. Every figure has a public source
// and a date; when one changes, update it here (both pages read this file).
// Chosen for the questions a judge asks: where do people buy clothes now, how many
// sellers could use TAILA, who those sellers are, and is online buying growing.
export const FACTS = [
  { n: '5,5 млн', k: 'ln.f1', text: 'аккаунтов Instagram в Кыргызстане — это 82% от численности населения (у одного человека может быть несколько). Одежду сегодня продают там, через директ.',
    src: 'NapoleonCat, ноябрь 2026', url: 'https://napoleoncat.com/stats/instagram-users-in-kyrgyzstan/' },
  { n: '21 700', k: 'ln.f2', text: 'торговых мест на вещевых рынках Бишкека. Это и есть наши будущие магазины, не считая Instagram-магазинов и торговых центров.',
    src: 'Нацстатком, II квартал 2026, Economist.kg', url: 'https://economist.kg/biznes/2026/06/01/skolko-rynkov-i-torgovykh-tsentrov-rabotaet-v-kyrgyzstane-dannye-natsstatkoma/' },
  { n: '75%', k: 'ln.f3', text: 'продавцов из Кыргызстана на Wildberries работают в одиночку или вдвоём. Им нужен простой инструмент, а не склад и бухгалтерия.',
    src: 'Опрос Wildberries, апрель 2025, Economist.kg', url: 'https://economist.kg/marketplaces/2025/05/23/poriadka-75-prodavtsov-iz-kr-rabotaiut-v-odinochku-ili-vdvoiem-issliedovaniie-wildberries/' },
  { n: '$600 млн', k: 'ln.f4', text: 'внутренний рынок электронной торговли по данным на август 2026 (за 2025 год было $525 млн). Вместе с покупками из-за рубежа — больше $1 млрд.',
    src: 'Минцифры КР через FOR.kg, август 2026', url: 'https://www.for.kg/news-928388-ru.html' },
  { n: '88,5%', k: 'ln.f5', text: 'жителей пользуются интернетом — 6,5 млн человек. Покупатель уже в телефоне; не хватает только наличия магазина рядом.',
    src: 'DataReportal, Digital 2026', url: 'https://datareportal.com/reports/digital-2026-kyrgyzstan' },
  { n: '55', k: 'ln.f6', text: 'пунктов Wildberries в Кыргызстане принимают товары у местных продавцов — в 3 раза больше, чем в январе 2026. Площадки активно забирают продавцов Бишкека к себе.',
    src: 'Wildberries через Economist.kg, октябрь 2026', url: 'https://economist.kg/novosti-kompanii/2026/10/28/pvz-wildberries-kyrgyzstan/' },
];

/** Sources for the competition note (Wildberries store pickup, warehouse attacks). */
export const SRC = {
  wbPickup: { src: 'Wildberries через Economist.kg, октябрь 2026', url: 'https://economist.kg/novosti-kompanii/2026/10/29/wildberries-click-collect-kyrgyzstan/' },
  wbAttacks: { src: 'Economist.kg, июль 2026', url: 'https://economist.kg/marketplaces/2026/07/23/wildberries-vyplaty-selleram-kr/' },
  wbFees: { src: 'Точка Банк, июль 2026', url: 'https://tochka.com/knowledge/marketpleisy/komissii-wildberries-za-cto-platit-marketpleisu/' },
};
