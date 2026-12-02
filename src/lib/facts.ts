// Numbers shown on the front page and the About page. Every figure has a public source
// and a date; when one changes, update it here (both pages read this file).
// Chosen for the questions a judge asks: where do people buy clothes now, how many
// sellers could use TAILA, who those sellers are, and is online buying growing.
export const FACTS = [
  { n: '4,75 млн', k: 'ln.f1', text: 'пользователей Instagram в Кыргызстане — 70,5% населения. Одежду сегодня продают там, через директ.',
    src: 'NapoleonCat, сентябрь 2026', url: 'https://napoleoncat.com/stats/instagram-users-in-kyrgyzstan/' },
  { n: '21 700', k: 'ln.f2', text: 'торговых мест на вещевых рынках Бишкека. Это и есть наши будущие магазины, не считая Instagram-магазинов и торговых центров.',
    src: 'Нацстатком, II квартал 2026, Economist.kg', url: 'https://economist.kg/biznes/2026/06/01/skolko-rynkov-i-torgovykh-tsentrov-rabotaet-v-kyrgyzstane-dannye-natsstatkoma/' },
  { n: '75%', k: 'ln.f3', text: 'продавцов из Кыргызстана на Wildberries работают в одиночку или вдвоём. Им нужен простой инструмент, а не склад и бухгалтерия.',
    src: 'Опрос Wildberries, апрель 2025, Economist.kg', url: 'https://economist.kg/marketplaces/2025/05/23/poriadka-75-prodavtsov-iz-kr-rabotaiut-v-odinochku-ili-vdvoiem-issliedovaniie-wildberries/' },
  { n: '$525 млн', k: 'ln.f4', text: 'внутренний рынок электронной торговли в 2025 году, рост 15% за год.',
    src: 'Кабинет министров, Economist.kg', url: 'https://economist.kg/ekonomika/2025/10/30/obiem-rynka-eliektronnoi-kommiertsii-kyrghyzstana-dostigh-525-mdollarov/' },
];

/** Sources for the competition note (Wildberries store pickup, warehouse attacks). */
export const SRC = {
  wbPickup: { src: 'Wildberries через Economist.kg, октябрь 2026', url: 'https://economist.kg/novosti-kompanii/2026/10/29/wildberries-click-collect-kyrgyzstan/' },
  wbAttacks: { src: 'Economist.kg, июль 2026', url: 'https://economist.kg/marketplaces/2026/07/23/wildberries-vyplaty-selleram-kr/' },
  wbFees: { src: 'Точка Банк, июль 2026', url: 'https://tochka.com/knowledge/marketpleisy/komissii-wildberries-za-cto-platit-marketpleisu/' },
};
