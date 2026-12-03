import { formatCurrency, type NumericInput } from "@/lib/decimal/money";

export function MoneyDisplay({
  amount,
  currency = "IDR",
  className,
}: {
  amount: NumericInput;
  currency?: string;
  className?: string;
}) {
  return (
    <span className={className ?? "font-mono tabular-nums"}>
      {formatCurrency(amount, currency)}
    </span>
  );
}
