import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Construction } from "lucide-react";
import type { ReactNode } from "react";

type Props = {
  title: string;
  description?: string;
  children?: ReactNode;
};

export function PagePlaceholder({ title, description, children }: Props) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>

      {children ?? (
        <Card className="border-dashed">
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <Construction className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-base">Módulo em construção</CardTitle>
                <CardDescription>
                  Esta tela faz parte da estrutura inicial. CRUD, validações e regras de negócio
                  serão implementados nas próximas etapas.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Estrutura de rotas, navegação e layout corporativo já disponíveis.
          </CardContent>
        </Card>
      )}
    </div>
  );
}
