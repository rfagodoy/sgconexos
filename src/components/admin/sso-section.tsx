import { useCallback, useEffect, useState } from "react";
import { Building2, Check, Info, Loader2, Plus, ShieldAlert, Trash2, Wifi } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AccessProfile } from "@/lib/admin/types";
import { temTodasAsPermissoes } from "@/lib/admin/regras-administracao";
import { TODAS_PERMISSOES, usePermissions } from "@/lib/auth/permissions";
import {
  AVISO_CAMPOS_DO_PROVEDOR,
  SSO_PADRAO,
  LOGIN_EMERGENCIA,
  avisoHttps,
  redirectUri,
  urlDescoberta,
  validarSso,
  type SsoConfig,
  type TipoProvedorSso,
} from "@/lib/auth/sso-config";

function Rotulo({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
    </p>
  );
}

/**
 * Login único com Entra ID ou ADFS.
 *
 * A tela nunca recebe o `clientSecret` gravado — só se existe ou não. Deixar o
 * campo em branco ao salvar mantém o que está lá; é o caso normal de quem só
 * mudou o rótulo do botão.
 *
 * Os campos que dizem quem é o provedor (1.4.33) só ficam abertos para quem tem
 * todas as permissões do sistema: o servidor recusa a troca vinda de um
 * administrador menor (ver `CAMPOS_DO_PROVEDOR`), e a tela os desliga com a
 * explicação, como a tela de perfis faz com as permissões que o autor não tem.
 */
export function SsoSection({ podeEditar }: { podeEditar: boolean }) {
  const { all: minhasPermissoes } = usePermissions();
  const podeProvedor = podeEditar && temTodasAsPermissoes(minhasPermissoes, TODAS_PERMISSOES);
  const [cfg, setCfg] = useState<SsoConfig>({ ...SSO_PADRAO });
  const [temSegredo, setTemSegredo] = useState(false);
  const [perfis, setPerfis] = useState<AccessProfile[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  const [teste, setTeste] = useState<{ ok: boolean; mensagem: string; detalhe?: string } | null>(
    null,
  );

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const [{ getSsoConfig }, { listProfiles }] = await Promise.all([
        import("@/lib/admin/sso-actions"),
        import("@/lib/admin/profile-actions"),
      ]);
      const [config, listaPerfis] = await Promise.all([getSsoConfig(), listProfiles()]);
      const { temSegredo: tem, ...resto } = config;
      setCfg({ ...SSO_PADRAO, ...resto, clientSecret: "" });
      setTemSegredo(tem);
      setPerfis(listaPerfis);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const set = <K extends keyof SsoConfig>(campo: K, valor: SsoConfig[K]) =>
    setCfg((anterior) => ({ ...anterior, [campo]: valor }));

  const erros = validarSso(cfg, temSegredo || cfg.clientSecret.trim().length > 0);
  const aviso = avisoHttps(cfg.urlBase);

  async function salvar() {
    setSalvando(true);
    try {
      const { saveSsoConfig } = await import("@/lib/admin/sso-actions");
      // Linha de mapeamento sem grupo é linha não preenchida: sai antes de
      // gravar, porque o servidor recusa grupo vazio (1.4.31).
      await saveSsoConfig({
        data: {
          ...cfg,
          mapeamentos: cfg.mapeamentos.filter((mapeamento) => mapeamento.grupo.trim()),
        },
      });
      toast.success(
        cfg.habilitado
          ? "Login pela empresa ligado."
          : "Configuração salva. O login pela empresa está desligado.",
      );
      await carregar();
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  }

  async function testar() {
    setTestando(true);
    setTeste(null);
    try {
      const { testarSso } = await import("@/lib/admin/sso-actions");
      setTeste(
        await testarSso({
          data: {
            ...cfg,
            mapeamentos: cfg.mapeamentos.filter((mapeamento) => mapeamento.grupo.trim()),
          },
        }),
      );
    } catch (erro) {
      setTeste({
        ok: false,
        mensagem: "Falha ao testar.",
        detalhe: erro instanceof Error ? erro.message : String(erro),
      });
    } finally {
      setTestando(false);
    }
  }

  if (carregando) {
    return (
      <div className="py-10 text-center text-sm text-muted-foreground">
        Carregando configuração de login…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Building2 className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-sm font-semibold">Login pela conta da empresa (SSO)</h2>
          <p className="text-xs text-muted-foreground">
            Entra ID (Azure AD) ou ADFS 2016 em diante, por OpenID Connect.
          </p>
        </div>
      </div>

      {/* Liga/desliga em destaque: é o parâmetro que muda como TODO MUNDO entra. */}
      <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-muted/30 p-4">
        <div className="min-w-0">
          <p className="text-sm font-medium">Usar o login da empresa</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {cfg.habilitado ? (
              <>
                Todos entram pelo provedor. A conta{" "}
                <code className="rounded bg-muted px-1">{LOGIN_EMERGENCIA}</code> continua entrando
                por usuário e senha — é a saída caso o provedor fique fora do ar.
              </>
            ) : (
              <>
                Desligado: o sistema autentica pelo cadastro de usuários, com senha própria. Nada
                abaixo é usado.
              </>
            )}
          </p>
        </div>
        <Switch
          checked={cfg.habilitado}
          disabled={!podeProvedor}
          onCheckedChange={(marcado) => set("habilitado", marcado)}
        />
      </div>

      {podeEditar && !podeProvedor && (
        <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 p-3 text-[11px] text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {AVISO_CAMPOS_DO_PROVEDOR} Eles aparecem desligados para você; o texto do botão e os
            mapeamentos de grupo continuam editáveis.
          </span>
        </div>
      )}

      <Separator />

      {/* Provedor */}
      <section className="space-y-4">
        <Rotulo>Provedor</Rotulo>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Tipo</Label>
            <Select
              value={cfg.tipo}
              disabled={!podeProvedor}
              onValueChange={(valor) => set("tipo", valor as TipoProvedorSso)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="entra">Entra ID (Azure AD)</SelectItem>
                <SelectItem value="adfs">ADFS local (2016+)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {cfg.tipo === "entra" ? (
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Directory (tenant) ID</Label>
              <Input
                value={cfg.tenantId}
                disabled={!podeProvedor}
                onChange={(evento) => set("tenantId", evento.target.value)}
                placeholder="00000000-0000-0000-0000-000000000000"
              />
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Servidor ADFS</Label>
              <Input
                value={cfg.adfsHost}
                disabled={!podeProvedor}
                onChange={(evento) => set("adfsHost", evento.target.value)}
                placeholder="adfs.empresa.com.br"
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Client ID (ID do aplicativo)</Label>
            <Input
              value={cfg.clientId}
              disabled={!podeProvedor}
              onChange={(evento) => set("clientId", evento.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">
              Client Secret {temSegredo && <span className="text-emerald-600">· já gravado</span>}
            </Label>
            <Input
              type="password"
              value={cfg.clientSecret}
              disabled={!podeProvedor}
              onChange={(evento) => set("clientSecret", evento.target.value)}
              placeholder={temSegredo ? "Deixe em branco para manter" : "Cole o segredo"}
            />
          </div>
        </div>

        {(cfg.tenantId || cfg.adfsHost) && (
          <p className="text-[11px] text-muted-foreground">
            Endereço de descoberta:{" "}
            <code className="break-all rounded bg-muted px-1">
              {urlDescoberta(cfg)}/.well-known/openid-configuration
            </code>
          </p>
        )}
      </section>

      <Separator />

      {/* Endereço de retorno */}
      <section className="space-y-4">
        <Rotulo>Endereço do sistema</Rotulo>
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">
            Endereço público (como o usuário acessa)
          </Label>
          <Input
            value={cfg.urlBase}
            disabled={!podeProvedor}
            onChange={(evento) => set("urlBase", evento.target.value)}
            placeholder="https://conexos.empresa.com.br"
          />
        </div>

        {cfg.urlBase.trim() && (
          <div className="rounded-lg border border-border bg-muted/30 p-3">
            <p className="text-[11px] font-medium">
              Registre este endereço de retorno no provedor:
            </p>
            <code className="mt-1 block break-all text-xs text-primary">
              {redirectUri(cfg.urlBase)}
            </code>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              Precisa ser idêntico, incluindo maiúsculas e a ausência de barra no fim.
            </p>
          </div>
        )}

        {aviso && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-[11px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{aviso}</span>
          </div>
        )}
      </section>

      <Separator />

      {/* Grupos → perfis */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <Rotulo>Grupos do provedor → perfil de acesso</Rotulo>
          <Button
            size="sm"
            variant="outline"
            disabled={!podeProvedor}
            onClick={() =>
              set("mapeamentos", [...cfg.mapeamentos, { grupo: "", perfilId: perfis[0]?.id ?? "" }])
            }
          >
            <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar
          </Button>
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 p-3 text-[11px] text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Quem entrar recebe o perfil do <strong>primeiro</strong> grupo que casar, de cima para
            baixo. Sem nenhum casamento, vale o perfil do cadastro do usuário — quem sai do grupo
            volta para ele na entrada seguinte. No Entra ID o claim de grupos costuma trazer o{" "}
            <strong>GUID</strong> do grupo, não o nome — cole aqui exatamente o que o provedor
            envia.
          </span>
        </div>

        {cfg.mapeamentos.length === 0 && (
          <p className="text-xs text-muted-foreground">
            Nenhum mapeamento. Todos entram com o perfil que estiver no cadastro.
          </p>
        )}

        <div className="space-y-2">
          {cfg.mapeamentos.map((mapeamento, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                value={mapeamento.grupo}
                disabled={!podeProvedor}
                placeholder="Nome ou GUID do grupo"
                className="flex-1"
                onChange={(evento) => {
                  const novos = [...cfg.mapeamentos];
                  novos[i] = { ...novos[i], grupo: evento.target.value };
                  set("mapeamentos", novos);
                }}
              />
              <Select
                value={mapeamento.perfilId}
                disabled={!podeProvedor}
                onValueChange={(valor) => {
                  const novos = [...cfg.mapeamentos];
                  novos[i] = { ...novos[i], perfilId: valor };
                  set("mapeamentos", novos);
                }}
              >
                <SelectTrigger className="w-44">
                  <SelectValue placeholder="Perfil" />
                </SelectTrigger>
                <SelectContent>
                  {perfis.map((perfil) => (
                    <SelectItem key={perfil.id} value={perfil.id}>
                      {perfil.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                size="icon"
                variant="ghost"
                disabled={!podeProvedor}
                className="h-8 w-8 shrink-0 text-destructive hover:text-destructive"
                onClick={() =>
                  set(
                    "mapeamentos",
                    cfg.mapeamentos.filter((_, j) => j !== i),
                  )
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Nome do claim de grupos</Label>
            <Input
              value={cfg.claimGrupos}
              disabled={!podeProvedor}
              onChange={(evento) => set("claimGrupos", evento.target.value)}
              placeholder="groups"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Texto do botão de entrada</Label>
            <Input
              value={cfg.rotuloBotao}
              disabled={!podeEditar}
              onChange={(evento) => set("rotuloBotao", evento.target.value)}
              placeholder={SSO_PADRAO.rotuloBotao}
            />
          </div>
        </div>
      </section>

      {erros.length > 0 && cfg.habilitado && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3">
          <p className="text-xs font-medium text-destructive">Falta preencher para poder ligar:</p>
          <ul className="mt-1 list-inside list-disc text-[11px] text-muted-foreground">
            {erros.map((erro) => (
              <li key={erro}>{erro}</li>
            ))}
          </ul>
        </div>
      )}

      {teste && (
        <div
          className={`rounded-lg border p-3 ${
            teste.ok
              ? "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40"
              : "border-destructive/40 bg-destructive/5"
          }`}
        >
          <p className="flex items-center gap-1.5 text-xs font-medium">
            {teste.ok ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-destructive" />
            )}
            {teste.mensagem}
          </p>
          {teste.detalhe && (
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all text-[11px] text-muted-foreground">
              {teste.detalhe}
            </pre>
          )}
        </div>
      )}

      <div className="flex gap-2">
        <Button variant="outline" onClick={testar} disabled={!podeEditar || testando}>
          {testando ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Wifi className="mr-1.5 h-3.5 w-3.5" />
          )}
          Testar provedor
        </Button>
        <Button
          onClick={salvar}
          disabled={!podeEditar || salvando || (cfg.habilitado && erros.length > 0)}
          className="flex-1"
        >
          {salvando ? "Salvando…" : "Salvar configuração de login"}
        </Button>
      </div>
    </div>
  );
}
