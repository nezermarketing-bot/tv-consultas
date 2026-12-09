// Documentos de teste documentados pelo fornecedor. A chave de teste só aceita estes.
export const SANDBOX_FIXTURES = [
  { canonical: "52998224725", label: "Fixture: nada consta", expected: "nada_consta" },
  { canonical: "11144477735", label: "Fixture: falhou", expected: "falhou" },
  { canonical: "39053344705", label: "Fixture: processando ~40s (202)", expected: "processando" },
  { canonical: "12345678909", label: "Fixture: concluída com restrições fictícias", expected: "concluida" },
] as const;

export const isSandboxFixture = (canonical: string) => SANDBOX_FIXTURES.some((f) => f.canonical === canonical);
