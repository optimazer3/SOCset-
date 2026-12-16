export const usernamePattern = '^[A-Za-z0-9_]{3,24}$';
export const passwordMinLength = 15;
export const passwordMaxLength = 128;

export type Credentials = { username: string; password: string };
export type PublicUser = { id: string; username: string };

export const authErrors = {
  INVALID_INPUT: 'Логин должен содержать 3–24 латинских символа, цифры или подчёркивания. Пароль — от 15 до 128 символов.',
  USERNAME_TAKEN: 'Этот логин уже занят.',
  INVALID_CREDENTIALS: 'Неверный логин или пароль.',
  RATE_LIMITED: 'Слишком много попыток. Попробуй через минуту.',
  REQUEST_FAILED: 'Не удалось выполнить запрос. Попробуй ещё раз.',
};
