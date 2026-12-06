// What the neighbours built: the regional players an investor will compare TAILA with.
// Used by the front page (short cards) and the About page (full table). Every number has
// a public source and a date (checked 6 Dec 2026); when one changes, update it here.
// Russian text lives here; Kyrgyz text for the same keys is in ky-pages.ts.

export type Player = {
  k: string;          // key prefix for Kyrgyz text: `${k}.n`, `${k}.m`, `${k}.s`, `${k}.l`
  name: string;
  where: string;      // country and start year
  model: string;      // what they are
  scale: string;      // the headline numbers
  lesson: string;     // what it means for TAILA
  src: string;
  url: string;
};

export const PLAYERS: Player[] = [
  {
    k: 'rg.uz', name: 'Uzum', where: 'Узбекистан, с 2022',
    model: 'Маркетплейс + банк + рассрочка + свои склады и пункты выдачи',
    scale: 'Оценка $2,3 млрд (март 2026). 17 000+ местных продавцов, 1 500 пунктов выдачи, оборот маркетплейса $500 млн+ за 2025.',
    lesson: 'Выиграл деньгами и логистикой: склады, банк, рассрочка. Это сотни миллионов долларов. Мы не строим склады: пункт выдачи — сам магазин.',
    src: 'TechCrunch, март 2026; bne IntelliNews, февраль 2026',
    url: 'https://techcrunch.com/2026/03/10/uzbekistans-uzum-valuation-rises-1.5x-in-seven-months-to-2-3b/',
  },
  {
    k: 'rg.kz', name: 'Kaspi.kz', where: 'Казахстан',
    model: 'Суперприложение: платежи, кредиты и маркетплейс с комиссией',
    scale: 'Оборот маркетплейса 6,7 трлн тенге за 2025 (около $13 млрд), 7,4 млн активных покупателей, комиссия с продавца в среднем 10,5%.',
    lesson: 'Комиссия работает, когда у площадки есть платежи и миллионы покупателей. У продавца рынка в Бишкеке такой площадки нет, а 10% с каждой продажи для него, по нашей гипотезе, слишком много — проверяем в интервью.',
    src: 'Kaspi.kz, итоги 2025 года',
    url: 'https://ir.kaspi.kz/media/4Q__FY_2025_Financial_Results.pdf',
  },
  {
    k: 'rg.gd', name: 'Garderob', where: 'Казахстан (Актобе)',
    model: 'Площадка только для одежды: брендовые вещи в состоянии «как новые»',
    scale: '180 000+ пользователей, оценка $8 млн (март 2025), посевной раунд $2,5 млн (сентябрь 2025).',
    lesson: 'Нишевая площадка одежды из Центральной Азии может привлечь инвестиции. Они начали с покупателя; мы — с продавца и его наличия.',
    src: 'Digital Business, март и сентябрь 2025',
    url: 'https://digitalbusiness.kz/2025-03-27/startap-garderob-privlek-investitsii-ot-evropeyskogo-fonda-po-otsenke-8-mln/',
  },
  {
    k: 'rg.wb', name: 'Wildberries и Ozon', where: 'Россия, работают в Кыргызстане',
    model: 'Маркетплейсы с комиссией, складами и пунктами выдачи',
    scale: 'Оборот Ozon в Кыргызстане за 2025 вырос в 1,5 раза, заказы — на 68%. Wildberries с осени 2026 даёт самовывоз из магазинов: +142% покупателей формата за май–сентябрь.',
    lesson: 'Спрос на «найти онлайн — забрать в магазине» уже есть, и гиганты идут за ним. Наш продавец — тот, кто не хочет комиссии и чужих правил.',
    src: 'Akchabar, март 2026; Wildberries через Economist.kg, октябрь 2026',
    url: 'https://www.akchabar.kg/en/news/elektronnaya-kommertsiya-v-kirgizstane-uskoryaet-rost-vbajalyjaodcdqwn',
  },
];

/** Kazakhstan shows where Kyrgyz online retail is heading: almost all of it goes through marketplaces. */
export const KZ_MARKETPLACES = {
  n: '92%',
  text: 'онлайн-продаж Казахстана идёт через маркетплейсы (первое полугодие 2025, рынок $3,4 млрд). Магазин без площадки остаётся без онлайна. Кыргызстан идёт тем же путём.',
  src: 'PwC Казахстан, 2025',
  url: 'https://www.pwc.com/kz/en/publications/e-commerce-analysis/e-commerce-6m2025.html',
};
