# Come provare la sincronizzazione

Elenco di prove da fare a mano sul comportamento del sync: cosa fare, cosa deve succedere, e quando
invece è un bug da segnalare. Servono Chrome e i suoi strumenti di sviluppo, niente altro.

Il filo che tiene insieme tutto: **l'app è usata dove la connessione è instabile o assente per giorni,
e i dati raccolti offline non devono mai andare persi.** Quasi tutte le prove qui sotto verificano
proprio questo, cioè che di fronte a un problema l'app si fermi e lo dica, invece di buttare via
qualcosa.

> ⚠️ Le prove **10** e **11** cancellano il database locale: sono l'ultima cosa da fare, e non su un
> dispositivo con dati che servono.

---

## Prima di iniziare

**Aprire gli strumenti**: F12 (o Ctrl+Shift+I / Cmd+Option+I). Servono tre schede:

| Scheda | A cosa serve |
| --- | --- |
| **Network** | vedere le chiamate: `token` (rinnovo della sessione), `graphql` (dati), `signout` (logout vero) |
| **Console** | i messaggi dell'app |
| **Application** → Storage | `IndexedDB` (i dati raccolti) e `Local Storage` (i token della sessione) |

**Andare offline**: Network → menù *No throttling* → **Offline**. Ricordarsi di rimetterlo su *No
throttling* dopo.

**Bloccare solo il rinnovo della sessione**: in Network, click destro su una chiamata a `token` →
**Block request URL**. Da quel momento la lista dei blocchi si gestisce dal pannello *Network request
blocking* (⋮ → More tools). La casella in alto lo attiva e disattiva: è il modo per simulare "il
server di autenticazione non risponde" senza toccare la rete.

**Dove sono i token**: Application → Local Storage → chiavi `dino_auth_token` (vale 15 minuti) e
`dino_refresh_token` (la credenziale che permette di rinnovare). Si possono modificare con doppio
click: cambiare un carattere basta a renderli inutilizzabili, ed è il modo per simulare una sessione
scaduta.

**Dove sono i dati**: Application → IndexedDB. È lì che restano i documenti raccolti offline, anche a
app chiusa. Se un test dice "i dati devono essere ancora lì", si guarda qui.

**Nota sui messaggi in console**: i log descritti sotto compaiono solo nelle build di sviluppo. Su un
ambiente di produzione le prove valgono comunque, ma si giudicano da Network e da quello che si vede a
schermo.

**Il badge**: il puntino rosso con il `!` sull'icona di sync, in alto. È l'unico segnale che un
operatore sul campo riceve, quindi in ogni prova è importante notare se è acceso o spento.

---

## 1. Il sync normale fa qualcosa

**Cosa fare** — Online e con la sessione attiva, toccare l'icona di sync.

**Cosa deve succedere** — In Network: una chiamata a `token` **e** le query `graphql` delle varie
collection. La rotellina gira mentre lavora e si ferma alla fine. Badge spento.

Poi **la rotellina non deve ripartire da sola**. Il sync fa un giro, non due. In console si vede un
`Rebuilding the sync for …` per collection: è normale, è il costo di un giro su questi ambienti. Se
avevi modificato qualcosa poco prima, compare **una riga in più**, per la sola collection che ha
mandato il dato — anche quello è corretto: quel documento ha bisogno di un secondo passaggio per
tornare giù come il server l'ha registrato.

**È un bug se** — non parte nessuna chiamata; o la rotellina continua a girare all'infinito; oppure il
sync riparte una seconda volta da solo su **tutte** le collection, con un secondo blocco di
`Rebuilding` lungo quanto il primo.

---

## 2. Chiudere la sessione e rientrare

**Cosa fare** — Toccare l'icona di logout e scegliere **Chiudi la sessione e mantieni i dati**. Dalla
pagina di login, accedere con **lo stesso account**.

**Cosa deve succedere** — La schermata di caricamento iniziale se ne va **quando i dati sono pronti**,
non dopo un'attesa fissa: su un ambiente con molte collection sono pochi secondi, non venticinque. In
console si vede un `Running the sync for …` per collection e **nessun** `Rebuilding the sync for …`.
Poi la rotellina si ferma e non riparte.

Subito dopo, modificare un dato qualsiasi e salvarlo: **il salvataggio deve riuscire**. È il momento
più delicato di tutta la sequenza — il database della sessione nuova esiste prima che le sue collection
ci siano — e prima veniva perso in silenzio.

**Un ricaricamento della pagina vale come questa prova.** Quello che conta non è chiudere la sessione,
è che lo strato dati riparta: un F5 con la sessione ancora valida ricrea il database e le collection
esattamente allo stesso modo. Vale la pena saperlo perché è la cosa da dire agli utenti — per vedere
qualcosa di nuovo basta ricaricare, non serve uscire e rientrare.

**È un bug se** — la schermata iniziale resta su per venticinque secondi con la rete che non fa più
niente; o parte un secondo giro di sync su tutte le collection; o il dato modificato subito dopo
l'accesso non si salva, o dà un errore in console.

---

## 3. Permessi cambiati da un amministratore

Servono due utenze: un amministratore e un rilevatore, che chiamiamo A. È la prova del caso più
frequente sul campo: a un gruppo che già esiste viene aggiunto un elenco di metriche.

**Cosa fare**

1. Con A, aprire una sezione metriche (per esempio Aree) e annotare **quali vede** e **il totale**
   degli elementi.
2. Con l'amministratore, aggiungere al gruppo di A alcune metriche che prima non aveva.
3. Con A, **ricaricare la pagina**.

**Cosa deve succedere** — Le metriche nuove compaiono nella lista, e con esse i form data a esse
associati. Il totale degli elementi cresce di conseguenza. Non serve uscire e rientrare.

In console, nell'ordine: `First pull complete for user_data, user_group, user_role after …`, che deve
comparire **prima** di `FULL CONTEXT`; poi `Permissions widened since the last session:` con gli id
nuovi; poi un `Backfill for …` per ogni collection interessata; infine `Grants recorded`.

> **Il primissimo avvio con questa versione non scarica niente in più.** Non esiste ancora un elenco
> registrato con cui confrontarsi, quindi l'app lo registra e basta, e nessun `Backfill for …` compare.
> È voluto. Il meccanismo si vede dal cambio di permessi **successivo**, quindi questa prova va fatta
> due volte: la prima registra, la seconda verifica.

**Poi la direzione opposta** — Con l'amministratore, togliere quelle metriche dal gruppo di A. Con A,
ricaricare.

Le metriche revocate spariscono dalla lista e il totale cala. In Application → IndexedDB i documenti
**sono ancora lì**: non si cancella niente, mai. I form data legati a quelle metriche invece **restano
visibili**: è una scelta e non un difetto, perché nasconderli nasconderebbe anche i record raccolti
offline e non ancora inviati, che l'utente non potrebbe più né vedere né esportare.

**È un bug se** — le metriche nuove non compaiono neanche al secondo ricaricamento; o il totale degli
elementi non corrisponde a quello che la lista mostra; o dei documenti spariscono da IndexedDB.

---

## 4. Raccolta offline

**Cosa fare** — Network → Offline. Creare un record (un form data, per esempio) e salvarlo.

**Cosa deve succedere** — Il salvataggio riesce senza errori. In Network non parte niente. In
Application → IndexedDB il documento c'è. L'icona di sync diventa "sync disabilitato". Toccare in giro
non produce messaggi di errore.

**È un bug se** — il salvataggio fallisce, o l'app chiede di riautenticarsi, o compaiono errori.

---

## 5. Ritorno online: il recupero è automatico

**Cosa fare** — Dopo la prova 4, rimettere la rete su *No throttling* e **non toccare niente**.

**Cosa deve succedere** — Entro pochi secondi: una chiamata a `token` (l'app rinnova la sessione da
sola) e poi le `graphql`, tra cui la mutation che manda su il record creato offline. Badge spento.

**È un bug se** — bisogna toccare l'icona o ricaricare la pagina perché il record parta.

---

## 6. Sessione lunga lasciata aperta

**Cosa fare** — Lasciare l'app aperta e ferma su una pagina per una ventina di minuti, con la scheda
Network aperta.

**Cosa deve succedere** — Una chiamata a `token` circa ogni **11 minuti e 15 secondi**, prima che il
token scada: l'app rinnova in anticipo, così nessuna operazione dell'utente incappa in una sessione
scaduta. In console (build di sviluppo) `NEXT PRE-EMPTIVE TOKEN REFRESH IN …` dice quanto manca alla
prossima.

**È un bug se** — non arriva nessun rinnovo e poi, al primo click, l'app va al login o si blocca.

---

## 7. Il server di autenticazione non risponde

Questa è la prova più importante: è la situazione che sul campo si presenta come "la sincronizzazione
si è fermata".

**Cosa fare** — Online, bloccare l'URL di `token` (vedi *Prima di iniziare*) e aspettare che il token
in corso scada — al massimo 15 minuti. Chi non vuole aspettare: modificare `dino_refresh_token` in
Local Storage e toccare l'icona di sync.

**Cosa deve succedere**

1. **Il badge si accende** sull'icona di sync, e il tooltip spiega che la sincronizzazione è ferma.
2. **L'app resta usabile**: si naviga tra le sezioni, si leggono i dati già scaricati, si possono
   raccogliere dati nuovi, che restano in IndexedDB.
3. **Nessun logout, nessun redirect**: l'app non porta al login da sola.

**È un bug se** — l'app va al login senza chiedere niente; oppure i click sul menù non fanno niente e
si resta bloccati sulla pagina; oppure non si riesce a salvare.

---

## 8. La via d'uscita, e la via di ritorno

**Cosa fare** — Dallo stato della prova 7, toccare l'icona di sync.

**Cosa deve succedere** — L'app **prima riprova**: in Network parte una chiamata a `token`. Se
fallisce ancora, compare la domanda: *"La sincronizzazione è ferma e non è più possibile salvare i dati
fino a un nuovo accesso. Vuoi chiudere la sessione, mantenendo i dati su questo dispositivo, e andare
alla pagina di accesso?"* con **Vai alla pagina di accesso** e **Più tardi**.

- **Più tardi** → non cambia niente: badge acceso, sessione ancora aperta, dati al loro posto.
- **Sbloccare l'URL e toccare di nuovo l'icona** → la sessione si riprende da sola: badge spento,
  ripartono le `graphql`, e **il dialogo non compare**. È la prova che un tap è sufficiente quando la
  connessione torna.
- **Vai alla pagina di accesso** → si arriva al login. Da verificare lì:
  - in IndexedDB **i dati ci sono ancora**;
  - sulla pagina di login c'è un avviso che **nomina l'account** i cui dati sono sul dispositivo;
  - in Network **non** c'è nessuna chiamata a `signout`: la sessione è stata chiusa solo in locale, i
    dati non sono stati toccati.

**È un bug se** — il tap non riprova mai e mostra subito il dialogo; oppure andando al login i dati
sparissero; oppure l'avviso non nominasse l'account.

---

## 9. Il backlog riparte dopo il nuovo accesso

**Cosa fare** — Dalla pagina di login della prova 8, sbloccare l'URL e accedere **con lo stesso
account**.

**Cosa deve succedere** — I dati raccolti nel frattempo partono verso il server: in Network le mutation
`graphql`. Nulla è andato perso.

**È un bug se** — il database si presenta vuoto, o i dati raccolti offline non arrivano al server.

---

## 10. Il logout ora chiede ⚠️

**Cosa fare** — Toccare l'icona di logout.

**Cosa deve succedere** — Compare la domanda: *"Vuoi uscire cancellando tutti i dati locali, oppure
solo chiudere la sessione mantenendo i dati su questo dispositivo?"* con tre risposte.

- **Annulla** → non succede niente: sessione intatta, dati al loro posto.
- **Chiudi la sessione e mantieni i dati** → si arriva al login, in IndexedDB i dati ci sono ancora,
  nessuna chiamata a `signout`.
- **Esci e cancella i dati** → chiamata a `signout`, IndexedDB **svuotato**, e sulla pagina di login
  nessun avviso su dati rimasti (giustamente: non ce ne sono più).

**Poi, con la sincronizzazione in corso o offline** — Toccare di nuovo l'icona di logout mentre gira la
rotellina della sincronizzazione, oppure con la rete staccata. L'icona funziona lo stesso: la domanda
compare, **Esci e cancella i dati** è grigio con una riga che spiega il perché, mentre **Chiudi la
sessione e mantieni i dati** e **Annulla** funzionano. Quando la sincronizzazione finisce, o torna la
rete, il pulsante grigio si riattiva da solo, senza dover chiudere la domanda.

**È un bug se** — il logout cancella i dati senza chiedere, se "mantieni i dati" li cancella
comunque, se l'icona di logout non si può toccare, o se "cancella i dati" si può scegliere mentre la
sincronizzazione è in corso.

---

## 11. Un altro utente sullo stesso dispositivo ⚠️

**Cosa fare** — Dal login, accedere con un account **diverso** da quello che ha raccolto i dati.

**Cosa deve succedere** — Il database locale viene ricreato vuoto: l'utente nuovo non vede i dati del
precedente. È voluto, ed è la ragione per cui l'avviso sulla pagina di login dice con quale account
bisogna rientrare per non perdere i dati.

**È un bug se** — il nuovo utente vede i dati di un altro operatore.

---

## 12. Il pulsante "nuovo schema" ⚠️

**Cosa fare** — Con un amministratore, creare un gruppo che abbia **solo un ruolo** (per esempio
supervisor) e nessuno schema selezionato, e assegnarci un utente B. Entrare come B e aprire la sezione
Forms, poi la sezione Reports.

**Cosa deve succedere** — Il pulsante **Nuovo form** (nei Reports **Nuovo report**), in alto a destra
accanto al filtro, **non compare** in nessuna delle due. Compare solo se il gruppo di B contiene la voce "All form schemas" (o "All report schemas"):
il permesso di creare uno schema non dipende dal ruolo soltanto, serve il permesso su **tutti** gli
schemi, perché uno schema che ancora non esiste non può essere elencato nel gruppo di nessuno.

**La seconda metà della prova**, che richiede di scrivere l'indirizzo a mano — sempre come B, andare su
`/forms/schema/create`, compilare nome ed etichetta e salvare. L'editor si apre lo stesso (non c'è
ancora un guard sulla rotta) e lo schema viene scritto in locale, ma il server lo rifiuta: **il badge si
accende subito** sull'icona di sync, arriva una notifica che nomina la collection e l'errore, e **non**
compaiono gli snackbar "Resyncing". La sincronizzazione di quella collection si ferma al primo rifiuto.

**È un bug se** — il pulsante Nuovo form compare a un gruppo senza "All form schemas"; oppure se, dopo il
salvataggio da URL diretto, non succede niente di visibile e la rotellina continua a girare.

---

## 13. Il gruppo amministratore ⚠️

**Cosa fare** — Creare un nuovo gruppo e selezionare il ruolo **admin**.

**Cosa deve succedere** — "All form schemas" e "All report schemas" entrano da soli negli elementi del
gruppo, e accanto a ciascuno c'è un **lucchetto** al posto della × che toglie una voce: non si possono
togliere, e finché il ruolo è admin la colonna "In group" degli schemi non ha nemmeno "Clear". Se si
toglie il ruolo admin e se ne sceglie un altro, il lucchetto sparisce e tornano rimovibili. Con un
ruolo diverso da admin non viene aggiunto niente: la scelta degli schemi resta libera.

**È un bug se** — un gruppo admin si salva senza i due "All", o se il lucchetto resta anche dopo aver
cambiato ruolo.

---

## 14. I gruppi dei form, offline ⚠️

**Prima di iniziare** — Il server deve già avere il nuovo campo dei gruppi, leggibile da tutti e
scrivibile da chi può modificare i form. Se manca il campo, la sincronizzazione dei form si ferma del
tutto; se manca solo il permesso di scrittura, si fermano i salvataggi dei form, anche quelli che non
toccano i gruppi. È la prima cosa da escludere se questa prova fallisce.

**Cosa fare** — Aprire un form esistente in modifica, scheda **Gruppo**. Aggiungere un gruppo nuovo
(per esempio "Salute", scrivendo il nome e scegliendo "Crea il gruppo") e uno già usato da un altro
form, cambiare il colore di uno dei due e salvare. Poi **staccare la rete** e ripetere su un secondo
form: togliere un gruppo, aggiungerne un altro, salvare. Tornare nella pagina Form.

**Cosa deve succedere** — Offline, la pagina Form mostra subito i form nelle sezioni dei loro gruppi:
un form in due gruppi compare in tutte e due le sezioni, un form pubblico compare anche in "Form
pubblici", un form senza gruppi in "Senza gruppo". Riattaccare la rete e aspettare la
sincronizzazione: su un **secondo dispositivo** (o dopo essere rientrati con lo stesso utente) i gruppi
dei due form sono quelli salvati, compreso quello tolto offline.

**È un bug se** — dopo il ritorno online un form perde i suoi gruppi o ne ritrova uno tolto; se un form
modificato con una versione precedente dell'app perde i gruppi che aveva; oppure se il badge di sync si
accende sulla collection dei form.

---

## 15. I gruppi dei report, offline ⚠️

**Prima di iniziare** — Come per la prova 14, il server deve già avere il campo dei gruppi dei report,
leggibile e scrivibile da chi può modificare i report: se manca, la sincronizzazione dei report si
ferma del tutto, o si fermano tutti i loro salvataggi.

**Cosa fare** — Aprire un report esistente in modifica, sezione **Gruppi** sotto i campi del report.
Aggiungere un gruppo nuovo (per esempio "Finanza") e salvare. Poi **staccare la rete**, aprire un
secondo report, assegnargli lo stesso gruppo e uno nuovo, salvare. Tornare nella pagina Report.

**Cosa deve succedere** — Offline, la pagina Report mostra subito i report nelle sezioni dei loro
gruppi, e quelli senza gruppo in "Senza gruppo"; i gruppi dei report non compaiono tra quelli proposti
per i form, e viceversa. Riattaccare la rete e aspettare la sincronizzazione: su un **secondo
dispositivo** i gruppi dei due report sono quelli salvati.

**È un bug se** — dopo il ritorno online un report perde i suoi gruppi; se rigenerando l'auto-report
di un form (salvando il form con "Genera report") il report perde i gruppi che aveva; oppure se il
badge di sync si accende sulla collection dei report.

---

## 16. Una metrica creata da chi non è amministratore ⚠️

**Prima di iniziare** — Il server deve avere la migration che aggiunge le metriche nuove ai gruppi di
chi le crea (`grant_new_metrics_to_creator`). Servono un utente **non amministratore** i cui gruppi
non hanno "all" per i casi, un utente con "all" per i casi, e un amministratore. Per controllare i
gruppi, chiedere a uno sviluppatore la query sui gruppi (conta gli id e i doppioni).

**Cosa fare** — Con l'utente non amministratore, pagina **Metriche** → Casi: creare un caso. Poi
**staccare la rete**, crearne un secondo, e riattaccarla. Poi modificare il nome di uno dei due e
sincronizzare. Ripetere la creazione con l'utente con "all" e con l'amministratore.

**Cosa deve succedere** — Per l'utente non amministratore i due casi si vedono subito, anche offline, e
restano visibili dopo il ritorno online e dopo aver ricaricato la pagina; nei suoi gruppi compaiono
tutti e due, una volta sola, e la modifica del nome non li aggiunge di nuovo. Per l'utente con "all" e
per l'amministratore i gruppi non cambiano. Il badge di sync resta spento.

**È un bug se** — la creazione dà un errore di salvataggio; il badge si accende sulla collection dei
gruppi; un caso creato sparisce dopo la sincronizzazione; oppure un gruppo si ritrova lo stesso caso
due volte.

## 17. Una modifica lenta non si perde

**Prima di iniziare** — Serve uno sviluppatore con accesso `psql` a un database **di prova** (mai
quello di produzione), e due form data visibili all'utente di prova: chiamiamoli A e B. Il caso da cui
nasce la prova: un utente cancella 28 form data su un dispositivo, un secondo dispositivo le riceve
tutte, un terzo ne riceve una sola, e le altre 27 non arrivano più, nemmeno ricaricando la pagina.

**Cosa fare** — Aprire l'app con l'utente di prova sulla lista che contiene A e B. Lo sviluppatore, in
una prima sessione `psql`, lancia:

```sql
BEGIN;
UPDATE form_data SET _deleted = true WHERE id = '<id di A>';
SELECT pg_sleep(20);
COMMIT;
```

e, durante i 20 secondi di attesa, in una seconda sessione:

```sql
UPDATE form_data SET _deleted = true WHERE id = '<id di B>';
```

Su un'istanza con `live: false`, toccare l'icona di sync dopo che B è sparito e di nuovo dopo la fine
dei 20 secondi. Infine ricaricare la pagina.

**Cosa deve succedere** — B sparisce subito dalla lista; A sparisce pochi secondi dopo la fine
dell'attesa (o al tocco successivo dell'icona). Dopo il ricaricamento non c'è nessuno dei due.

**È un bug se** — A resta nella lista, anche dopo aver ricaricato la pagina: il dispositivo ha saltato
una modifica e non la recupererà più da solo. Da segnalare con l'ora esatta e gli id dei due record.

## 18. Modifiche offline e modifiche di un altro utente

**Prima di iniziare** — Servono due dispositivi (o due browser) con lo stesso utente o con due utenti che
vedono gli stessi form data, e tre form data esistenti: A, B e C. Gli orologi dei dispositivi devono
essere giusti.

**Cosa fare** — Sul dispositivo 1, **staccare la rete** e modificare, in quest'ordine, C, poi A, poi B,
lasciando passare un minuto tra una modifica e l'altra. Tra la modifica di A e quella di B, sul
dispositivo 2 (online) modificare B e sincronizzare. Poi riattaccare la rete del dispositivo 1 e
sincronizzare. Infine sincronizzare il dispositivo 2.

**Cosa deve succedere** — Sul server, e sul dispositivo 2 dopo la sincronizzazione, A, B e C hanno le
modifiche del dispositivo 1: per B vale quella del dispositivo 1, che è la più recente.

**Variante** — Ripetere, ma questa volta la modifica di C sul dispositivo 2 si fa **dopo** quella di C
sul dispositivo 1 (ancora offline), e prima di riattaccare la rete il dispositivo 1 crea anche un form
data nuovo. Deve vincere la modifica di C del dispositivo 2, la più recente; il form data nuovo arriva
sul server. Alla fine della sincronizzazione del dispositivo 1 il messaggio in basso dice che alcune
modifiche non sono state salvate sul server, nomina «form data (1)» e rimanda alle notifiche, dove c'è
una notifica nuova che dice la stessa cosa e il perché: è la C del dispositivo 1, rifiutata perché più
vecchia. Nella prima prova né il messaggio né la notifica devono comparire.

**È un bug se** — una modifica più recente sparisce: la B del dispositivo 1 nella prima prova, la C del
dispositivo 2 nella variante. È un bug anche se nella variante il messaggio o la notifica non compaiono, o se
compaiono nella prima prova. Da segnalare con l'ora di ogni modifica e l'id dei record.

---

## 19. Ricaricare la pagina durante il primo sync

**Prima di iniziare** — Serve un utente che vede molti form data (qualche migliaio) e l'accesso alla
console di Hasura. In DevTools: Application → Storage → *Clear site data*.

**Cosa fare** — Fare login e, mentre il primo sync sta ancora scaricando (la rotellina gira da qualche
secondo), premere **F5**. Lasciare finire il sync dopo il ricaricamento. Poi, nella console di Hasura
(Data → SQL), eseguire per `form_data` e per `"case"`:

```sql
SELECT updated_at, count(*) FROM form_data GROUP BY updated_at ORDER BY count(*) DESC LIMIT 5;
```

**Cosa deve succedere** — Nessun gruppo nuovo con l'ora della prova: il ricaricamento non rimanda al
server i dati appena scaricati. Alla fine del sync nessun messaggio di modifiche non salvate, e nessuna
notifica nuova.

**È un bug se** — compare un gruppo di migliaia di righe con l'ora della prova (il dispositivo ha
riscritto la collection), oppure il messaggio dice che alcune modifiche non sono state salvate senza che
nessuno abbia modificato niente. Da segnalare con l'ora del ricaricamento.

---

## Se compare "i dati sono corrotti"

Non è una prova da provocare, è una situazione da riconoscere. Se il server rifiuta dei documenti — di
norma dopo un import massivo di migliaia di form data — il badge resta acceso e un tocco sull'icona di
sync mostra: *"I dati sono corrotti, non possono essere salvati. Contatta l'amministratore, oppure
esporta i dati dalla tua area utente e poi esci."* Un solo pulsante, e nessuna azione che chiuda la
sessione.

**Come comportarsi**: la sessione viene tenuta aperta di proposito perché si possa **esportare il
database dall'area utente** (Backup and Restore → Backup Data), pannello visibile agli amministratori e
solo dove la funzione di backup è attiva — se l'operatore sul campo non è amministratore, l'export lo
fa qualcun altro da quel dispositivo. Se al click compare *"Il backup non può ancora essere creato:
alcuni dati sono ancora in caricamento"*, il file non è stato scaricato: si aspetta qualche secondo e si
riprova, senza uscire. Se invece compare *"È in corso una sincronizzazione"*, il file è stato scaricato
ma può contenere solo una parte dei dati: si aspetta che la rotellina si fermi e si scarica di nuovo.
Il logout è l'unica via d'uscita e cancella i dati: va fatto
**dopo** l'export, e solo dopo che un amministratore ha guardato il file. Il messaggio non nomina il
documento colpevole: quello si trova nell'errore in console o su Sentry.

---

## Limite noto, da non segnalare come bug

Se va giù il **server dei dati** (le chiamate `graphql`) mentre quello di autenticazione risponde, il
badge non si accende e la rotellina può continuare a girare. È un buco conosciuto e già a elenco: da
non confondere con i casi della prova 7, dove il badge deve accendersi.

---

## Cosa non deve succedere mai, in nessuna prova

1. Dati raccolti che spariscono senza che nessuno abbia scelto di cancellarli.
2. L'app che porta al login senza aver chiesto niente.
3. L'utente bloccato su una pagina, con i click che non fanno niente.
4. Il badge acceso mentre tutto funziona, o spento mentre la sincronizzazione è ferma.
5. La rotellina che gira all'infinito.
6. Un sync che riparte da solo su tutte le collection, senza che nessuno l'abbia chiesto.
7. Un dato salvato subito dopo l'accesso che non arriva nel database locale.
8. Il totale degli elementi che non corrisponde a quello che la lista sta mostrando.

## Come segnalare un problema

Utile allegare, oltre al numero della prova e a cosa si aspettava di vedere:

- l'ora esatta (serve a ritrovare la richiesta nei log del server);
- uno screenshot della **Console**, con eventuali righe rosse;
- uno screenshot della **Network** filtrata su `token`, oppure l'export in HAR (click destro →
  *Save all as HAR*) — attenzione: l'HAR contiene i token della sessione, va condiviso solo
  internamente;
- se il dubbio riguarda i dati: uno screenshot di Application → IndexedDB, per dire se i documenti
  c'erano ancora.
