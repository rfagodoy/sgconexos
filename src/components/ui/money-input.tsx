import * as React from "react";
import { Input } from "@/components/ui/input";
import { digitsToRaw, formatAmount } from "@/lib/money";

export interface MoneyInputProps extends Omit<
  React.ComponentProps<typeof Input>,
  "value" | "onChange" | "type"
> {
  /** Valor cru em string, ex.: "1234.56" (ou "" quando vazio). */
  value: string;
  /** Recebe o valor cru já normalizado, ex.: "1234.56". */
  onChange: (raw: string) => void;
  /** Código da moeda (BRL, USD…) para exibir a máscara com o símbolo. */
  currency?: string;
}

/**
 * Campo de valor monetário com máscara automática: o usuário digita apenas
 * números e a pontuação é preenchida em tempo real. Mantém no estado o valor
 * cru ("1234.56") e exibe formatado conforme a moeda.
 */
export const MoneyInput = React.forwardRef<HTMLInputElement, MoneyInputProps>(
  ({ value, onChange, currency, inputMode = "numeric", ...props }, ref) => (
    <Input
      ref={ref}
      inputMode={inputMode}
      value={formatAmount(value, currency)}
      onChange={(event) => onChange(digitsToRaw(event.target.value))}
      {...props}
    />
  ),
);
MoneyInput.displayName = "MoneyInput";
