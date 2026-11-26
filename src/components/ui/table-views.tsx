import { useState } from "react";
import { usePreferenciaPersistida } from "@/lib/preferences/persistido";
import { Bookmark, Save, Trash2 } from "lucide-react";
import { Button } from "./button";
import { Input } from "./input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "./dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import type { FilterValue } from "@/components/conexos/data-table";

export interface TableView {
  id: string;
  nome: string;
  filters: Record<string, FilterValue | undefined>;
}

/**
 * Visões salvas de uma tabela, persistidas NO BANCO por usuário.
 *
 * Antes ficavam em `window.localStorage`, que é isolado por ORIGEM: a visão
 * salva abrindo o sistema por `localhost` não existia ao abrir pelo IP da rede,
 * e sumia ao limpar cache ou trocar de máquina. Ver `preferences/persistido.ts`.
 * O que já estava no navegador é promovido para o banco na primeira carga.
 */
export function useTableViews(storageKey: string) {
  const [views, persistViews] = usePreferenciaPersistida<TableView[]>(storageKey, []);

  const saveView = (nome: string, filters: Record<string, FilterValue | undefined>) => {
    const id = Math.random().toString(36).slice(2, 8);
    persistViews([...views, { id, nome, filters }]);
  };

  const deleteView = (id: string) => persistViews(views.filter((view) => view.id !== id));

  return { views, saveView, deleteView };
}

interface ViewsButtonProps {
  views: TableView[];
  currentFilters: Record<string, FilterValue | undefined>;
  onApply: (filters: Record<string, FilterValue | undefined>) => void;
  onSave: (nome: string, filters: Record<string, FilterValue | undefined>) => void;
  onDelete: (id: string) => void;
}

export function ViewsButton({
  views,
  currentFilters,
  onApply,
  onSave,
  onDelete,
}: ViewsButtonProps) {
  const [saveOpen, setSaveOpen] = useState(false);
  const [nome, setNome] = useState("");

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="h-8 gap-1.5">
            <Bookmark className="h-3.5 w-3.5" /> Visões
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel>Visões salvas</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {views.length === 0 && (
            <p className="px-2 py-2 text-xs text-muted-foreground">Nenhuma visão salva.</p>
          )}
          {views.map((view) => (
            <div key={view.id} className="flex items-center gap-1 px-1">
              <DropdownMenuItem
                className="flex-1 cursor-pointer"
                onClick={() => onApply(view.filters)}
              >
                {view.nome}
              </DropdownMenuItem>
              <button
                type="button"
                className="shrink-0 rounded p-1 text-muted-foreground hover:text-destructive transition-colors"
                onClick={() => onDelete(view.id)}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              setNome("");
              setSaveOpen(true);
            }}
          >
            <Save className="mr-2 h-3.5 w-3.5" /> Salvar visão atual...
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Salvar visão</DialogTitle>
          </DialogHeader>
          <Input
            value={nome}
            onChange={(event) => setNome(event.target.value)}
            placeholder="Nome da visão..."
            autoFocus
            onKeyDown={(event) => {
              if (event.key === "Enter" && nome.trim()) {
                onSave(nome.trim(), currentFilters);
                setSaveOpen(false);
              }
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveOpen(false)}>
              Cancelar
            </Button>
            <Button
              disabled={!nome.trim()}
              onClick={() => {
                if (nome.trim()) {
                  onSave(nome.trim(), currentFilters);
                  setSaveOpen(false);
                }
              }}
            >
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
