# Claude Deck — Claude Code numa tecla do Ulanzi D200X

[English](README.md) · **Português (Brasil)**

Plugin do **Ulanzi Studio** que coloca o **[Claude Code](https://code.claude.com) CLI** numa tecla do
**Ulanzi D200X**: abre o Claude num terminal, mostra o que ele está fazendo e aprova os pedidos de
permissão, no **Windows**.

![Teclas do Claude Deck, tema escuro: chamar o Claude, pronto, pensando, executando, aprovar, concluído e erro](docs/media/keys-pt.png)

![As mesmas teclas no tema claro](docs/media/keys-light-pt.png)

## Recursos

- **Uma tecla abre o Claude Code** no Windows Terminal ou no CMD, na pasta que você escolher (padrão:
  a raiz do disco). Use várias teclas, cada uma com a sua pasta e as suas opções: uma por projeto,
  por exemplo.
- **Estado ao vivo na tecla:** *Pronto* (com o modo de permissão: MANUAL, EDITS, PLANO, AUTO…),
  *Pensando*, *Lendo*, *Escrevendo*, *Executando*, *Pesquisando*, *Na web*, *Agentes*, *Concluído*
  e *Erro*.
- **Aprovar pelo deck:** quando o Claude pede permissão, a tecla vira um **APROVAR** verde pulsando,
  com o nome da ferramenta.
  - **Toque** aprova uma vez.
  - **Segurar** aprova para a sessão: só a regra que o Claude Code sugere para aquele comando, e só
    na memória. A tecla nunca muda o modo de permissão.
  - O diálogo do terminal continua valendo: responda de onde estiver.
- **Atalhos na tecla ociosa** (configuráveis): **toque** troca o modo de permissão (Shift+Tab),
  **segurar** troca o modelo (Alt+P). Enquanto o Claude trabalha, o toque traz a janela para a frente.
- **Várias sessões:** a tecla acompanha as sessões que ela abriu (ou todas, se preferir) e mostra a
  mais urgente, com `+N` para as outras.
- **Tema escuro ou claro** nas cores do Claude (Crail, Pampas, Dark, azul e verde). A tecla "chamar o
  Claude" é o símbolo do Claude: Pampas sobre Crail (escuro) ou Crail sobre Pampas (claro).
- **Português ou inglês:** segue o idioma do Ulanzi Studio, ou escolha no painel da tecla.
- **Mascote animado opcional:** escolha *Com mascote* e o mascote em pixel art do
  [Mascot Studio](https://github.com/Harriszed/mascot-studio) é baixado para o seu uso pessoal e
  encena cada estado, inclusive na tecla "chamar o Claude". Veja [Mascote](#mascote-opcional).
- **Convive com outros hooks:** o plugin só **acrescenta** os seus hooks em `~/.claude/settings.json`,
  com backup, e remove só os seus. As sessões do [Orca](https://github.com/stablyai/orca) são
  ignoradas, então o [Orca Deck](https://github.com/loserkids-hxcx/orca-deck) pode rodar junto.

## Como a tecla funciona

| A tecla mostra | Toque | Segurar |
|---|---|---|
| Símbolo do Claude (sem sessão) | abre o `claude` | abre o `claude` |
| **APROVAR** | aprova uma vez | aprova para a sessão (só a regra do comando pedido) |
| **PRONTO** / **CONCLUÍDO** | troca o modo (Shift+Tab) · ou só traz a janela | troca o modelo (Alt+P) · ou abre outra sessão |
| Trabalhando (pensando, executando…) | traz a janela para a frente | abre outra sessão |

O tempo de segurar é ajustável por tecla (de 0,6 a 3 s; padrão 1 s).

## Requisitos

- **Windows 10 ou 11** com o **Ulanzi Studio 3.x** e um **D200X** (D200 e D200H devem funcionar
  também). Abra o Studio pelo menos uma vez antes de instalar.
- **[Claude Code](https://code.claude.com)** instalado (`claude.exe` em `%USERPROFILE%\.local\bin`
  ou no PATH).
- **Windows Terminal** é o recomendado (o CMD também funciona).
- Mais nada: o plugin usa o Node.js que vem com o Ulanzi Studio.

macOS e Linux não são suportados por enquanto. O plugin usa APIs do Windows para achar e focar o
terminal, e o Ulanzi Studio não tem versão para Linux.

## Instalação

**Feche o Ulanzi Studio antes** (ícone da bandeja › Sair). Rode os comandos **no seu usuário, não
como Administrador**: um terminal elevado instala nas pastas da conta de administrador.

### Opção A — pelo release (sem clonar)

O Ulanzi Studio não tem botão de "instalar plugin de arquivo": um plugin local é só uma pasta dentro
da pasta `Plugins` do Studio. No PowerShell, um comando:

```powershell
$dst = "$env:APPDATA\Ulanzi\UlanziDeck\Plugins"; $zip = "$env:TEMP\claudedeck.zip"; New-Item -ItemType Directory -Force $dst | Out-Null; curl.exe -fsSL -o $zip "https://github.com/loserkids-hxcx/claude-deck/releases/latest/download/com.ulanzi.claudekey.ulanziPlugin.zip"; tar -xf $zip -C $dst; Remove-Item $zip; Write-Host "Instalado em: $dst\com.ulanzi.claudekey.ulanziPlugin"
```

Ou à mão:
1. Baixe `com.ulanzi.claudekey.ulanziPlugin.zip` do
   [release mais recente](https://github.com/loserkids-hxcx/claude-deck/releases/latest).
2. Extraia e mova a pasta `com.ulanzi.claudekey.ulanziPlugin`, **a que contém o `manifest.json`**,
   para `%APPDATA%\Ulanzi\UlanziDeck\Plugins`. Cuidado com o "Extrair tudo" do Windows: ele cria um
   nível de pasta a mais.

Para atualizar, rode o mesmo comando de novo (ou troque a pasta). As suas configurações e o mascote
ficam em `%APPDATA%\ClaudeDeck` e são mantidos.

### Opção B — pelo repositório

```powershell
git clone https://github.com/loserkids-hxcx/claude-deck.git
cd claude-deck
powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1 -Hooks
```

O instalador copia o plugin para a pasta `Plugins` do Studio, e o `-Hooks` também instala os hooks
do Claude Code. Outras opções:

| Opção | O que faz |
|---|---|
| *(nenhuma)* | só copia o plugin (instale os hooks depois, pelo painel da tecla) |
| `-Dev` | liga a pasta em vez de copiar (uma *junction*, para editar ao vivo) |
| `-Uninstall` | remove os hooks e o plugin (com `-Purge`, apaga também `%APPDATA%\ClaudeDeck`) |

Para atualizar: `git pull` e rode o instalador de novo.

### Depois

1. **Abra o Ulanzi Studio.** Depois de fechá-lo, espere uns **30 segundos** antes de abrir de novo:
   reabrir antes mata os serviços dos plugins e as teclas congelam.
2. Procure **Claude Deck** na lista de ações e arraste **Claude** para uma tecla.
3. No painel da tecla, clique em **Instalar hooks** (não precisa se você usou `-Hooks`).
4. Aperte a tecla. Sessões que já estavam abertas só aparecem depois de reabertas.

## Painel da tecla

Por tecla:

- **Abrir em:** Windows Terminal ou Prompt de comando (CMD).
- **Pasta:** onde o Claude começa. Vazio = a raiz do disco (`C:\`). Pode ser uma pasta de projetos
  (você escolhe o projeto dentro do Claude) ou um projeto só.
- **Acompanhar:** só as sessões abertas por esta tecla, ou todas (menos as do Orca).
- **Toque (pronto)**, **Segurar (pronto)** e **Tempo de segurar**.

Para todas as teclas:

- **Idioma:** Automático (idioma do Studio), Português ou English.
- **Tema:** Escuro ou Claro.
- **Mascote:** com (baixado na primeira vez) ou sem (símbolo do Claude e arte do terminal).
- **Hooks do Claude Code:** instalar, atualizar e remover.

## Hooks do Claude Code

Os hooks são como a tecla sabe o que o Claude está fazendo. O plugin os **acrescenta** em
`~/.claude/settings.json`:

- faz um backup antes (`settings.json.claude-deck-<data>.bak`);
- não mexe em nenhum outro hook, nem nos que usam os mesmos eventos;
- eles só falam com `127.0.0.1`, com um token aleatório (porta e token em
  `%APPDATA%\ClaudeDeck\config.json`);
- com o Ulanzi Studio fechado, o Claude Code funciona normalmente.

Num clone, também dá para gerenciá-los pela linha de comando, com qualquer Node 18+ ou o do Studio
(`C:\Program Files (x86)\Ulanzi Studio\nodejs\node.exe`):

```powershell
node scripts\hooks.js status
node scripts\hooks.js install
node scripts\hooks.js uninstall
```

## Mascote (opcional)

O mascote em pixel art vem do **[Mascot Studio](https://github.com/Harriszed/mascot-studio)**, um
projeto não oficial da comunidade. O personagem Claude é da Anthropic e esse projeto não dá licença
de redistribuição, por isso o Claude Deck **não o inclui**: ele é para o seu uso pessoal, baixado da
fonte direto para o seu computador.

![Com o mascote: a tecla "chamar o Claude" e as teclas de estado, temas escuro e claro](docs/media/mascot-pt.gif)

<sub>Só uma prévia: a arte do mascote não faz parte deste projeto (veja [docs/CREDITS.md](docs/CREDITS.md)).</sub>

Para usar, escolha **Mascote** › *Com mascote* em qualquer painel de tecla. Na primeira vez, o plugin
baixa do repositório do Mascot Studio no GitHub as animações que usa (alguns segundos) e troca todas
as teclas; depois disso, *Com* e *Sem* trocam na hora. A tecla "chamar o Claude" passa a mostrar o
mascote grande animado, e cada estado ganha as suas animações. *Sem mascote* volta para o símbolo do
Claude e a arte do terminal; os arquivos baixados ficam guardados.

- Os GIFs ficam em `%APPDATA%\ClaudeDeck\mascot`. Nada deles é executado, e nada sobre você é
  enviado: o plugin só pede os arquivos GIF públicos.
- Sem internet, ou para usar a sua cópia: `node scripts\import-mascots.js caminho\do\mascot-studio`
  (num clone deste repositório) importa um clone ou download local do Mascot Studio.

## Desinstalar

1. No painel da tecla, clique em **Remover hooks** (duas vezes, para confirmar), ou rode
   `node scripts\hooks.js uninstall` num clone.
2. Feche o Ulanzi Studio e apague `%APPDATA%\Ulanzi\UlanziDeck\Plugins\com.ulanzi.claudekey.ulanziPlugin`.
3. Opcional: apague `%APPDATA%\ClaudeDeck` (configurações e mascote).

Num clone, `scripts\install-windows.ps1 -Uninstall -Purge` faz os três passos.

## Limites conhecidos

- O D200X não mostra GIFs animados longos (aparece um "?" amarelo), então toda animação é curta
  (no máximo 36 quadros).
- O SDK do Ulanzi Studio não troca de página: quando uma tecla pede aprovação, o deck não vai até ela.
- Troca de modelo: o item *More models* do seletor de modelos do Claude não abre pela tecla. Segure
  de novo e o seletor volta ao topo.
- O terminal é achado pelo processo do `claude`. Sessões abertas antes de o plugin iniciar só ganham
  a janela depois de reabertas.
- O app Claude para desktop ainda não é suportado.

## Desenvolvimento

```powershell
node --test tests                 # testes (sessões, aprovação, instalador dos hooks, arte, idioma)
node scripts\generate-icons.js    # ícones do plugin a partir da arte própria
node scripts\package.js           # zip do release em dist\release (recusa GIFs e arquivos de execução)
```

Não precisa de `npm install`: não há dependências. Depois de mexer no plugin, reinicie o Ulanzi
Studio. O log do plugin é `plugin\com.ulanzi.claudekey.ulanziPlugin\debug.log` (fora do git).
Como funciona: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (em inglês). Segurança:
[SECURITY.md](SECURITY.md).

```text
plugin/com.ulanzi.claudekey.ulanziPlugin/   o plugin do Ulanzi Studio (manifest, serviço, arte, painel)
scripts/                                    instalador, hooks, importar mascote, ícones, pacote
tests/                                      testes node:test
docs/                                       arquitetura, imagens do README, notas de versão
```

## Licença e créditos

[MIT](LICENSE). Projeto não oficial, sem vínculo com a Anthropic nem com a Ulanzi. "Claude" e
"Claude Code" são marcas da Anthropic, usadas só para dizer com o que o plugin funciona. O protocolo
do Studio, o renderizador SVG/GIF e as ferramentas de GIF vêm do
[Orca Deck](https://github.com/loserkids-hxcx/orca-deck) (MIT, mesmo autor). O renderizador usa o
[resvg-js](https://github.com/yisibl/resvg-js) (MPL-2.0, `libs/core/vendor/resvg/LICENSE`) e o
[omggif](https://github.com/deanm/omggif) (MIT). Arte de terceiros: [docs/CREDITS.md](docs/CREDITS.md). O símbolo do Claude na tecla "chamar o Claude" vem do
[Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Claude_AI_symbol.svg) (dedicado ao domínio
público, CC0); o símbolo é marca da Anthropic. O mascote opcional não faz parte deste projeto
(veja [Mascote](#mascote-opcional)).

---

## 🍻 Me paga uma gelada!

Se esta ferramenta deixou a sua vida de dev um pouco mais fácil, considere mandar uns trocados para eu tomar uma cerveja gelada depois de subir os commits. Qualquer valor ajuda e mantém este projeto vivo!

[![Doe pelo Liberapay](https://liberapay.com/assets/widgets/donate.svg)](https://en.liberapay.com/loserkids/donate)

> **Observação:** para doar uma única vez, é só cancelar a renovação logo depois do primeiro pagamento!
