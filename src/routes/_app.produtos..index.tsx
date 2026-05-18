
function ConexosDoProduto({ produtoId }: { produtoId: string }) {
  const pessoas = usePessoas();
  const funcoes = funcoesStore.use();
  const list = getConexosByProduto(produtoId);
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Sparkles className="h-4 w-4" /> Conexos gerados ({list.length})
        </CardTitle>
        <CardDescription>
          Conexos vinculados a este produto. Use o botão no topo para regerar.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Pessoa</TableHead>
              <TableHead>Função</TableHead>
              <TableHead>Papel</TableHead>
              <TableHead>Origem</TableHead>
              <TableHead>Gerado em</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="h-16 text-center text-sm text-muted-foreground">
                  Nenhum conexo gerado para este produto.
                </TableCell>
              </TableRow>
            )}
            {list.map((c) => {
              const pessoa = pessoas.find((p) => p.id === c.pessoaId);
              const funcao = funcoes.find((f) => f.id === c.funcaoId);
              return (
                <TableRow key={c.id}>
                  <TableCell>{pessoa?.nome ?? "—"}</TableCell>
                  <TableCell>{funcao?.nome ?? "—"}</TableCell>
                  <TableCell>{c.papel}</TableCell>
                  <TableCell>
                    <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                      {c.origem === "VENDA" ? "Venda" : "Reexibição"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs tabular-nums">
                    {new Date(c.criadoEm).toLocaleString("pt-BR")}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
