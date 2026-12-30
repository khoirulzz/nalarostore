/** Accept common Indonesian/international phone formatting, but require real digits. */
export function isCheckoutPhone(value: string) {
  const phone = value.trim();
  const digits = phone.replace(/\D/g, "");
  return (
    phone.length >= 8 &&
    phone.length <= 25 &&
    /^\+?[0-9 ()-]+$/.test(phone) &&
    digits.length >= 8 &&
    digits.length <= 15
  );
}
