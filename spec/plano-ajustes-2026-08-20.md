# Plano de Ajustes — MusicLab Instrument (20/08/2026)

Comparação entre `spec/spec-frontend.md` e o código real nos dois repositórios
(`music-lab` = frontend, `instrument` = backend), a partir dos problemas
relatados na sessão "Execução #5" (desvios de milhares de cents/ms, cifra sem
rolagem). Cada item abaixo é **verificado no código**, não suposição.

---

## 1. O que já está correto (verificado, não precisa de ação)

| Item relatado | Situação real |
|---|---|
| "Desvio: 4803 cents · 1786990792246 ms" (timestamp gigante) | **Já corrigido.** `app/execucao/[sessaoId]/page.tsx:104-112` já monta `NotaTocadaWsMessage.timestampMs` a partir de `metronomo.obterTempoMs()` (tempo relativo à música), não `Date.now()`. O valor `1786990792246` é um epoch em ms — sintoma de uma versão anterior ao commit `b833326` ("Ajustes tablatura, inserido controle de velocidade da musica", 18/08). O print que motivou este plano é dessa versão antiga. |
| Cifra/tablatura não rolava acompanhando o tempo | **Já corrigido.** `CifraViewer.tsx` e `TabStaff.tsx` já mostram a lista/pauta **completa** desde o início (não só a nota atual) e calculam `indiceAtual` a cada `requestAnimationFrame` via `obterTempoMs()`, com `scrollIntoView`/auto-scroll horizontal seguindo o playhead. Implementado nos commits `ff5dfa7` e `0dc6021`. |
| Metrônomo / melodia de referência tocando no tempo | Implementado em `useMetronomo.ts` — clique + tom de referência sintetizados via `AudioContext`, sem `setInterval`, com suporte a 4 velocidades (50/75/100/125%). |
| Contrato REST/WS (tipos, endpoints principais) | `lib/types.ts` bate campo-a-campo com os DTOs Java (`NotaEsperadaDTO`, `FeedbackWsMessage` etc.). `POST /api/sessoes`, `GET /api/musicas`, `GET /api/musicas/{id}/cifra`, WS `/ws/execucao/{sessaoId}` — todos conferidos nos controllers e batem com `lib/api.ts`/`useExecucaoSocket.ts`. |

**Ação recomendada:** rodar a prática de novo com o build atual (`npm run dev`
no frontend + backend em `8080`) para confirmar visualmente que os dois
sintomas do print não se repetem. Se ainda aparecerem, é outro bug — não os
dois já descritos.

---

## 2. Corrigido nesta sessão

### 2.1 `GET /api/musicas/{id}/letra` não existe mais — frontend chamava endpoint errado
- **Backend** evoluiu (`3977629` — "Adiciona cifra de acordes+letra (CifraTexto) como novo formato de cifra") e expõe **`GET /api/musicas/{id}/cifra-texto`**, retornando `{ id, acordes: string[], conteudo }` (`CifraTextoDTO`).
- **Frontend** continuava chamando `GET /api/musicas/{id}/letra` (endpoint que era só "proposto" no spec antigo, nunca implementado) e esperava `{ id, musicaId, conteudo, fonte }`.
- Resultado prático: como a query roda com `retry:false` e falha silenciosa, a seção de letra/acordes **nunca aparecia** na tela de configuração, mesmo em músicas que já têm `cifra_texto` cadastrada no banco.
- **Correção aplicada**: `lib/api.ts` (`buscarCifraTexto` → `/cifra-texto`), `lib/types.ts` (`Letra` → `CifraTexto`, campos batendo com o DTO real), `LetraViewer.tsx` e `app/musicas/[id]/configurar/page.tsx` atualizados. `npx tsc --noEmit` limpo após a mudança.

### 2.2 Limpeza
- Removido `music-lab/cls` — arquivo de 0 bytes na raiz do repo (sobra de comando digitado no terminal errado), sem relação com o projeto.

---

## 3. Gaps reais que ainda existem (spec já documenta a maioria — aqui priorizados)

### 3.1 Alto valor / baixo risco

- **`instrument/scripts/` não commitado** — `gerar-seed-musica.mjs` e `exemplos/asa-branca.json` estão como untracked no backend. Se for ferramenta de uso corrente para popular músicas de teste, vale commitar; senão, adicionar ao `.gitignore` intencionalmente.
- **Tela de relatório (`/sessoes/[id]/relatorio`) não existe** — `finalizar()` em `ExecucaoPage` já navega para essa rota (`app/execucao/[sessaoId]/page.tsx:134`), mas não há `page.tsx` em `app/sessoes/[id]/relatorio/`. Hoje o usuário clica "Finalizar" e cai em 404. O backend já tem o endpoint pronto (`GET /api/sessoes/{id}/relatorio` → `RelatorioDTO`, implementado em `ExecucaoController`/`ProgressoService`) — é só construir a página que consome `api.buscarRelatorio`, que já existe em `lib/api.ts`.

### 3.2 Precisão da detecção — causa provável do "C8 esperado C4" do print

- `lib/pitch.ts#frequenciaParaNota` converte Hz → nota/oitava sem nenhum limite de faixa. O algoritmo de pitch (McLeod/pitchy) ocasionalmente trava num harmônico (2×, 4× a frequência real) — isso é consistente com "C4 esperado, C8 tocada, desvio 4803 cents" (4800 cents = exatamente 4 oitavas). Isso é uma questão de **acurácia de detecção**, plausivelmente ainda reproduzível mesmo com os dois bugs de timestamp/scroll já corrigidos.
- **Design proposto** (não implementado ainda — precisa de teste com microfone real, por isso não apliquei às cegas):
  - `Instrumento.frequenciaMinHz/frequenciaMaxHz` já existe no DTO (`lib/types.ts`) mas não é usado no client hoje.
  - Passar a faixa do instrumento selecionado para `useAudioCapture`/`frequenciaParaNota` e, ao detectar uma frequência fora da faixa, tentar dobrar/dividir por 2 (oitava abaixo/acima) até cair dentro da faixa antes de nomear a nota — padrão comum em afinadores para mitigar erro de oitava do YIN/McLeod.
  - Alternativa mais simples: no backend, `ComparacaoService.calcularDesvioCents` poderia normalizar oitava (dobrar/dividir a frequência tocada até o desvio cair abaixo de 600 cents) antes de reportar — mas isso mascara o problema em vez de corrigi-lo na fonte (a nota tocada real pode genuinamente estar errada, não só a oitava). Prefira corrigir no client, onde o algoritmo de pitch está.

### 3.3 Documentado no spec como pendência, ainda pendente (sem mudança nesta sessão)
- Sem player de faixa de áudio real (`Faixa.caminhoAudio` existe no banco, sem controller) — metrônomo sintetizado é o substituto atual, funcional mas não é a gravação real do instrumento.
- Falso positivo conhecido: tom de referência do metrônomo pode vazar pro microfone sem fone de ouvido (echoCancellation desligado de propósito).
- Sem reconexão automática de WebSocket.
- Sem autenticação — `NEXT_PUBLIC_USUARIO_ID` fixo.

---

## 4. Setup para rodar local (confirma o que o spec já diz — sem mudanças de config necessárias)

Backend (`instrument/`):
```
./mvnw spring-boot:run
# sobe em :8080, Postgres em localhost:5432/music_lab (application.properties)
```

Frontend (`music-lab/`):
```
npm install
npm run dev
# .env.local já aponta para http://localhost:8080 / ws://localhost:8080 — confirmado batendo com CorsConfig (allowedOrigins localhost:3000)
```

`NEXT_PUBLIC_USUARIO_ID` precisa ser um id existente na tabela `usuarios` —
não há endpoint de criação de usuário; inserir via SQL direto se o banco
estiver vazio.

---

## 5. Próximos passos sugeridos (ordem de prioridade)

1. Validar em bancada (microfone real) se o sintoma do print (desvio de
   oitava) ainda ocorre com os fixes de timestamp já em produção — decide se
   3.2 é realmente necessário agora ou é raro o suficiente pra esperar.
2. Implementar `/sessoes/[id]/relatorio` (3.1) — fecha o loop do MVP, backend
   já pronto.
3. Corrigir/commitar `instrument/scripts/` (decisão de 1 linha).
4. Se 3.2 se confirmar como problema real e frequente, implementar a correção
   de oitava no client.
