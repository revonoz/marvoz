export function scenario(
  visitors: number,
  enquiries: number,
  qualified: number,
  value: number,
  current: number,
  target: number,
) {
  if (
    ![visitors, enquiries, qualified, value, current, target].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 1e10,
    ) ||
    ![visitors, enquiries, qualified].every(Number.isInteger) ||
    !visitors ||
    !enquiries ||
    enquiries > visitors ||
    qualified > enquiries ||
    Math.max(target, current) > 100
  )
    return null;
  const rate = qualified / enquiries,
    delta = ((visitors * (target - current)) / 100) * rate;
  return { rate, delta, pipeline: delta * value };
}
