// A valid ADR-061 week for tests: 9:00 ص – 5:00 م from Saturday to Thursday, closed on Friday.
const DAY = [{ open: '09:00', close: '17:00' }];
export const WEEK_9_TO_5 = { sat: DAY, sun: DAY, mon: DAY, tue: DAY, wed: DAY, thu: DAY, fri: [] };
