/**
 * Словари локализации справочников IGDB для русского интерфейса.
 * Неизвестные значения возвращаются в оригинале без искажений.
 */

const GENRE_RU: Record<string, string> = {
  'Role-playing (RPG)': 'RPG',
  Shooter: 'Шутер',
  Adventure: 'Приключения',
  Platform: 'Платформер',
  Strategy: 'Стратегия',
  Indie: 'Инди',
  Simulator: 'Симулятор',
  "Hack and slash/Beat 'em up": 'Слэшер',
  Racing: 'Гонки',
  Fighting: 'Файтинг',
  Puzzle: 'Головоломка',
  'Turn-based strategy (TBS)': 'Пошаговая стратегия',
  'Real Time Strategy (RTS)': 'Стратегия в реальном времени',
  Tactical: 'Тактика',
  'Point-and-click': 'Квест',
  'Visual Novel': 'Визуальная новелла',
  'Card & Board Game': 'Карточная / настольная',
  Music: 'Музыкальная',
  Sport: 'Спорт',
  Arcade: 'Аркада',
  Pinball: 'Пинбол',
  'Quiz/Trivia': 'Викторина',
  MOBA: 'MOBA',
};

const THEME_RU: Record<string, string> = {
  Action: 'Экшен',
  Fantasy: 'Фэнтези',
  'Science fiction': 'Научная фантастика',
  Horror: 'Хоррор',
  Thriller: 'Триллер',
  Survival: 'Выживание',
  Historical: 'Историческая',
  Stealth: 'Стелс',
  Comedy: 'Комедия',
  Business: 'Бизнес',
  Drama: 'Драма',
  'Non-fiction': 'Документальная',
  Sandbox: 'Песочница',
  Educational: 'Образовательная',
  Kids: 'Для детей',
  'Open world': 'Открытый мир',
  Warfare: 'Война',
  Party: 'Для компании',
  Mystery: 'Детектив',
  Romance: 'Романтика',
  Cyberpunk: 'Киберпанк',
  'Post-apocalyptic': 'Постапокалипсис',
};

const MODE_RU: Record<string, string> = {
  'Single player': 'Один игрок',
  Multiplayer: 'Мультиплеер',
  'Co-operative': 'Кооператив',
  'Split screen': 'Разделённый экран',
  'Massively Multiplayer Online (MMO)': 'MMO',
  'Battle Royale': 'Королевская битва',
};

const PERSPECTIVE_RU: Record<string, string> = {
  'First person': 'От первого лица',
  'Third person': 'От третьего лица',
  'Bird view / Isometric': 'Изометрия',
  'Side view': 'Вид сбоку',
  Text: 'Текстовая',
  Auditory: 'Аудио',
  'Virtual Reality': 'VR',
};

const LANGUAGE_RU: Record<string, string> = {
  Russian: 'Русский',
  English: 'Английский',
  Japanese: 'Японский',
  French: 'Французский',
  German: 'Немецкий',
  Spanish: 'Испанский',
  'Spanish (Spain)': 'Испанский',
  'Spanish (Mexico)': 'Испанский (Лат. Америка)',
  Italian: 'Итальянский',
  Polish: 'Польский',
  Korean: 'Корейский',
  'Chinese (Simplified)': 'Китайский (упр.)',
  'Chinese (Traditional)': 'Китайский (трад.)',
  Portuguese: 'Португальский',
  'Portuguese (Brazil)': 'Португальский (Браз.)',
  'Portuguese (Portugal)': 'Португальский',
  Ukrainian: 'Украинский',
  Turkish: 'Турецкий',
  Czech: 'Чешский',
  Arabic: 'Арабский',
  Dutch: 'Нидерландский',
  Swedish: 'Шведский',
  Thai: 'Тайский',
  Vietnamese: 'Вьетнамский',
};

const REGION_RU: Record<string, string> = {
  Worldwide: 'Весь мир',
  Europe: 'Европа',
  'North America': 'Северная Америка',
  Japan: 'Япония',
  Australia: 'Австралия',
  'New Zealand': 'Новая Зеландия',
  China: 'Китай',
  Asia: 'Азия',
  Korea: 'Корея',
  Brazil: 'Бразилия',
};

function translate(dict: Record<string, string>, value: string, locale: string): string {
  if (locale !== 'ru') return value;
  return dict[value] ?? value;
}

export function localizeGameGenre(name: string, locale: string): string {
  return translate(GENRE_RU, name, locale);
}

export function localizeGameTheme(name: string, locale: string): string {
  return translate(THEME_RU, name, locale);
}

export function localizeGameMode(name: string, locale: string): string {
  return translate(MODE_RU, name, locale);
}

export function localizeGamePerspective(name: string, locale: string): string {
  return translate(PERSPECTIVE_RU, name, locale);
}

export function localizeGameLanguage(name: string, locale: string): string {
  return translate(LANGUAGE_RU, name, locale);
}

export function localizeGameRegion(name: string, locale: string): string {
  return translate(REGION_RU, name, locale);
}
