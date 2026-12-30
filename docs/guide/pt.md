# Guia de utilizador do Takeproof

## Visão geral

O Takeproof executa as suites de testes Playwright existentes no seu computador e transforma os resultados em evidências prontas para anexar a um ticket: capturas de ecrã, vídeos MP4 H.264 compactos, diagnóstico de falhas em linguagem clara e resumos HTML autónomos que abrem diretamente a partir do disco sem pedidos de rede externos.

O Takeproof funciona localmente a partir da linha de comandos ou através de uma interface web local à escuta exclusivamente em `127.0.0.1`. Nunca altera os ficheiros do projeto alvo durante a geração de evidências, nunca pede nem guarda palavras-passe e nunca aplica uma reparação de seletor sem aprovação humana explícita da alteração exata.

## Instalação

Pré-requisitos:

- Node.js `22.22.3+`, `24.15.0+` ou `26+`.
- Um projeto Playwright existente (`@playwright/test` `1.50.0` ou posterior para evidências e diagnóstico; `1.60.0` ou posterior com `locator.normalize()` para reparação de seletores) com as respetivas dependências e navegadores instalados.

Instale o ficheiro empacotado globalmente e verifique o comando:

```bash
npm install -g ./dist/takeproof-0.1.0.tgz
takeproof --version
takeproof --help
```

O Takeproof declara `ffmpeg-static` como dependência opcional para compressão MP4 H.264. Atrás de um proxy empresarial ou num ambiente sem acesso à rede, instale sem dependências opcionais e disponibilize um binário `ffmpeg` compatível com H.264 em `PATH`, passe `--ffmpeg` ou configure o caminho nas Definições:

```bash
npm install -g --omit=optional ./dist/takeproof-0.1.0.tgz
```

Caso não exista um binário `ffmpeg` compatível com H.264, o Takeproof continua a executar normalmente e entrega os vídeos gravados em formato `.webm` com o aviso explícito `webm-fallback`.

## Geração de evidências

O Takeproof procura `playwright.config.*` a partir de `--tests` para cima (ou utiliza `--config`) e resolve `@playwright/test` a partir do projeto alvo. Executa os testes com um ficheiro de configuração temporário junto ao original, remove-o ao terminar ou cancelar e mantém a pasta de trabalho do Playwright separada tanto do projeto alvo como da pasta de entrega.

Liste os testes correspondentes sem abrir o navegador, gere evidências para toda a suite ou filtre por ticket e tamanho máximo do vídeo:

```bash
takeproof list --tests ./tests
takeproof generate --tests ./tests --output ./evidence
takeproof generate --tests ./tests --output ./evidence --ticket TMA-101 --max-size 10
```

Comportamento da pasta de entrega:

- Os identificadores de ticket são extraídos primeiro das etiquetas do teste ou, na ausência destas, do título completo através do padrão de ticket (`[A-Z][A-Z0-9]+-\d+` por predefinição). Os testes sem ticket são publicados em `no-ticket/`.
- Cada pasta de ticket contém `summary.html` e uma subpasta por teste aprovado com `evidence.json`, capturas de ecrã PNG ordenadas (`01-...png`, `99-final.png`) e `video.mp4` (1280x720, 12 fotogramas por segundo, H.264 CRF 30 por predefinição).
- Os testes falhados são colocados exclusivamente em `<ticket>/_failed/` e nunca são misturados com evidências aprovadas nem incluídos na transferência ZIP do ticket.
- Se um teste que anteriormente tinha evidências aprovadas falhar numa execução posterior, as evidências anteriores são movidas para `<ticket>/_previous/`.
- `takeproof generate` nunca repara seletores, nunca repete com outro seletor nem oculta falhas.

## Limites de captura e relatório transparente

O Takeproof reporta apenas o que foi observado e indica de forma explícita todas as limitações:

- **Deteção de capturas de ecrã:** O Takeproof recolhe a captura de ecrã final automática de página inteira, as imagens anexadas com `testInfo.attach(...)` e os ficheiros PNG escritos dentro de `testInfo.outputPath(...)`. Imagens guardadas em caminhos arbitrários fora da pasta de saída do teste não podem ser detetadas.
- **Contextos de navegador próprios:** Se um teste criar o seu próprio contexto com `browser.newContext()`, o Playwright não grava vídeo automaticamente para esse contexto. O Takeproof assinala este facto de forma explícita na consola e em `summary.html`.
- **Nova tentativa e asserções:** Os testes aprovados apenas após uma nova tentativa e os testes sem asserções registadas são apresentados explicitamente com avisos tanto na consola como em `summary.html`.
- **Testes ignorados e falha esperada:** Os testes com resultado ignorado e os marcados como falha esperada são contabilizados no resumo e na consola e não produzem pastas de evidências aprovadas.
- **Diagnóstico de falhas:** Cada falha é classificada (`not-found`, `ambiguous`, `not-visible`, `disabled`, `covered`, `unstable`, `assertion`, `navigation`, `session`, `timeout`, `browser`, `code` ou `unknown`) com explicação clara, próximo passo sugerido e a mensagem original do Playwright. Falhas sem correspondência são apresentadas como `unknown` sem adivinhar a causa.

## Sessões autenticadas

O Takeproof nunca pede, lê nem guarda palavras-passe. Em alternativa, inicia sessão manualmente numa janela visível do navegador e o Takeproof guarda o estado resultante (cookies, `localStorage`, `IndexedDB` e `sessionStorage`) numa sessão com nome:

```bash
takeproof session login --tests ./tests --name admin --url https://app.example.com/login
takeproof session list
takeproof session check admin --tests ./tests
takeproof generate --tests ./tests --output ./evidence --session admin
takeproof session delete admin
```

Regras importantes de segurança e ciclo de vida:

- Os ficheiros de sessão são guardados fora de qualquer projeto alvo com permissões do sistema operativo restritas ao utilizador atual e expiram automaticamente (12 horas por predefinição).
- Qualquer pessoa com acesso a um ficheiro de sessão pode atuar com essa conta autenticada até a sessão expirar ou ser revogada. Elimine as sessões quando terminar e nunca as copie para um repositório.
- `session list` apresenta apenas metadados (nome, projeto, origem, data de criação e expiração) e nunca apresenta tokens nem cookies.
- Ao executar com `--session`, o Takeproof verifica a sessão antes de começar, confirma que a origem da sessão corresponde à origem alvo, ignora os projetos de dependência de início de sessão do Playwright e diagnostica redirecionamentos para o URL de início de sessão como `session`.

## Interface web local

Inicie a interface web local para selecionar projetos, gerir sessões, filtrar e executar testes, consultar galerias de evidências e vídeos, inspecionar diagnósticos de falhas, rever propostas de reparação e editar definições a partir do navegador:

```bash
takeproof web
takeproof web --port 4300 --no-open
```

Notas de segurança e funcionamento:

- O servidor fica à escuta apenas em `127.0.0.1` e apresenta no terminal um URL com token de utilização única. Abrir esse URL troca o token uma única vez por um cookie `HttpOnly` e `SameSite=Strict`.
- A interface não efetua pedidos de rede fora de `127.0.0.1`.
- Apenas uma execução ou reparação pode estar ativa em cada momento. Recarregar o navegador recupera o progresso em direto e cancelar interrompe a execução sem publicar evidências parciais.
- O ficheiro ZIP de evidências contém apenas evidências aprovadas e `summary.html`, excluindo `_failed` e `_previous`.

## Reparação de seletores

A reparação de seletores é estritamente opcional e separada de `generate`. Para guardar impressões digitais dos elementos nos testes aprovados na primeira tentativa, execute com `--learn`. Quando os seletores falharem posteriormente com `not-found` ou `ambiguous`, execute `repair` para inspecionar candidatos, experimentá-los em memória e rever propostas:

```bash
takeproof generate --tests ./tests --output ./evidence --learn
takeproof repair --tests ./tests --ticket TMA-101
takeproof repair --list
takeproof repair --apply <proposal-id>
takeproof repair --discard <proposal-id>
```

Regras de segurança aplicadas por `repair`:

- Os candidatos são experimentados em memória sem modificar qualquer ficheiro e têm de passar em 3 execuções completas consecutivas do teste.
- Nomes de candidatos que indiquem ações sensíveis (como eliminar, pagar, enviar, assinar ou cancelar) e candidatos de baixa confiança exigem confirmação explícita antes da experiência.
- A reparação altera apenas uma expressão de localizador literal na raiz da página; nunca altera asserções, dados de teste, tempos de espera nem ordem de passos, e apresenta um aviso destacado quando o mesmo localizador também é utilizado numa asserção.
- Cada proposta é aprovada individualmente; não existe opção para aceitar todas. Após aplicar uma proposta, o Takeproof executa todos os testes afetados e restaura automaticamente o ficheiro original se algum teste afetado falhar.
- Se não for encontrado nenhum elemento correspondente, o Takeproof indica que tal pode revelar uma alteração real ou um defeito na aplicação.

## Idiomas e definições

O Takeproof suporta seis idiomas na linha de comandos, na interface web e nos resumos de evidências: inglês (`en`), espanhol (`es`), francês (`fr`), alemão (`de`), italiano (`it`) e português europeu (`pt`).

A escolha do idioma segue esta ordem: `--lang`, Definições guardadas, idioma do sistema operativo ou do navegador e, por fim, `en`. Utilize `--evidence-lang` para escolher de forma independente o idioma de `summary.html`. Os nomes das opções, a saída `--json`, os códigos de saída (`0` aprovados, `1` falha de teste ou reparação indisponível, `2` erro de utilização, configuração ou sessão, `3` erro interno, `130` cancelada) e as mensagens originais do Playwright não são traduzidos:

```bash
takeproof generate --tests ./tests --output ./evidence --lang en --evidence-lang en
takeproof generate --tests ./tests --output ./evidence --ffmpeg /path/to/ffmpeg --json
```

As Definições guardadas (editáveis na interface web ou no ficheiro de definições do utilizador) incluem idioma da interface, idioma do resumo de evidências, padrão de ticket, câmara lenta (`300` ms por predefinição), dimensões da janela de visualização (`1280x720`), CRF de vídeo (`30`), tamanho máximo do vídeo, caminho personalizado do `ffmpeg`, canal do navegador predefinido, porta do servidor local (`4300`, aplicada no reinício seguinte) e duração da sessão (`12` horas). As opções da linha de comandos prevalecem sempre sobre as Definições guardadas para essa execução.
