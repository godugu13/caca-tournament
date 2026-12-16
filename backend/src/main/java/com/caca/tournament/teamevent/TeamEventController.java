package com.caca.tournament.teamevent;
import com.caca.tournament.model.Tournament;
import com.caca.tournament.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import org.springframework.dao.OptimisticLockingFailureException;
import java.util.*;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.web.multipart.MultipartFile;
@RestController @RequestMapping("/api/team-events") @RequiredArgsConstructor
public class TeamEventController {
 private final TeamEventRepository events;
 private final TournamentRepository tournaments;
 private final RegistrationRepository registrations;
 @Value("${TEAM_EVENT_SUPER_ADMIN_PIN:1123}") private String superPin;
 @Value("${TEAM_EVENT_ADMIN_PIN:1974}") private String teamPin;
 private boolean teamAdmin(String pin){return pin!=null && pin.equals(teamPin);}
 private boolean superAdmin(String pin){return pin!=null && pin.equals(superPin);}
 private boolean allowed(String pin,Tournament t){return pin!=null && pin.matches("[0-9]{4}") && (superAdmin(pin)||teamAdmin(pin)||pin.equals(t.getAdminPin())) && !"D".equalsIgnoreCase(t.getRecordStatus());}
 private Tournament source(String id,String pin){if(id==null||id.isBlank()) throw bad("Select a registration source"); return tournaments.findById(id).filter(t->allowed(pin,t)).orElseThrow(()->new ResponseStatusException(HttpStatus.FORBIDDEN,"Source access denied"));}
 private ResponseStatusException bad(String msg){return new ResponseStatusException(HttpStatus.BAD_REQUEST,msg);}
 private boolean independent(TeamEvent e){return "".equals(e.getSourceTournamentId());}
 private void requireRosterAdmin(String pin){
  if(pin==null||!pin.matches("[0-9]{4}")||!(superAdmin(pin)||teamAdmin(pin)||
     tournaments.findAll().stream().anyMatch(t->allowed(pin,t))))
   throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Use an authorized admin PIN.");
 }
 private boolean canManageRoster(TeamEvent e,String pin){
  return e.getRosterOwnerHash()!=null && pin!=null && pin.matches("[0-9]{4}") &&
    (superAdmin(pin)||teamAdmin(pin)||CaptainAccess.verify(pin,e.getRosterOwnerHash()));
 }
 private TeamEvent event(String id,String pin){TeamEvent e=events.findById(id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));if(independent(e)){
   if(!canManageRoster(e,pin))throw new ResponseStatusException(HttpStatus.FORBIDDEN);
  }else source(e.getSourceTournamentId(),pin);
  return e;}
 private final CaptainAccessRepository captainAccess;
 private final org.springframework.data.mongodb.core.MongoTemplate mongo;
 public record ResetRequest(String captainId,String phone) {}
 public record Recovery(String code,long expires) {}
 public record CaptainPhone(Long version,String captainId,String phone) {}
 public record ActivateRequest(String phone,String password,String code) {}
 public record CaptainLogin(String phone,String password) {}
 public record CaptainEvent(String id,String name) {}
 public record CaptainPlayer(String id,String name,Integer grade,Integer historicalRank,String style,String preference,String description,String team) {}
 public record CaptainView(String eventName,String teamName,String logo,Integer captainRank,int teamSize,List<CaptainPlayer> players,String token,Integer draftGrade,boolean draftPaused,Integer activeCaptain,List<String> rosterNames,boolean teamsLocked,LineupView lineup) {}
 private TeamEvent.Participant rosterCaptain(TeamEvent e,String teamId,String captainId){
  var t=e.getTeams().stream().filter(x->x.id().equals(teamId)).findFirst().orElseThrow(()->bad("Save the team first."));
  if(!e.isCaptainDraft()||t.playerIds().isEmpty()||!Objects.equals(t.playerIds().get(0),captainId))throw bad("Save captain assignment first.");
  return e.getParticipants().stream().filter(p->!p.cancelled()&&p.id().equals(captainId)).findFirst().orElseThrow(()->bad("Check captain assignment."));
 }
 private void uniquePhone(TeamEvent e,String captainId,String phone){
  String number=phoneKey(phone);
  if(number.isEmpty())throw bad("Enter a phone number containing digits.");
  var captains=new HashSet<String>();
  for(var t:e.getTeams())if(!t.playerIds().isEmpty())captains.add(t.playerIds().get(0));
  if(e.getParticipants().stream().anyMatch(p->captains.contains(p.id())&&!p.id().equals(captainId)&&!p.cancelled()&&number.equals(phoneKey(p.phone()))))
   throw bad("Another captain uses this phone. Correct the roster phone first.");
 }
 @PostMapping("/{id}/captains/{teamId}/phone")
 public TeamEvent correctPhone(@PathVariable String id,@PathVariable String teamId,@RequestHeader("X-Admin-Pin") String pin,@RequestBody CaptainPhone req){
  var e=event(id,pin);checkVersion(e,req.version());
  var p=rosterCaptain(e,teamId,req.captainId());
  uniquePhone(e,p.id(),req.phone());
  e.getParticipants().set(e.getParticipants().indexOf(p),new TeamEvent.Participant(p.id(),p.registrationId(),p.name(),req.phone().trim(),false,p.grade(),p.historicalRank(),p.style(),p.preference(),p.description()));
  return persist(e);
 }
 @GetMapping("/{id}/captains/access")
 public Map<String,String> accessStatus(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin){
  var e=event(id,pin);var result=new HashMap<String,String>();
  var records=new HashMap<String,CaptainAccess>();
  captainAccess.findAllById(e.getTeams().stream().map(t->id+":"+t.id()).toList()).forEach(c->records.put(c.getId(),c));
  for(var t:e.getTeams()){
   var c=records.get(id+":"+t.id());
   boolean linked=c!=null&&!t.playerIds().isEmpty()&&Objects.equals(c.getCaptainId(),t.playerIds().get(0));
   String status=linked&&c.getHash()!=null?"Password set":"Setup needed";
   if(linked&&c.getActivationExpires()!=null&&c.getActivationExpires()>System.currentTimeMillis())status+=" · Code pending";
   result.put(t.id(),status);
  }
  return result;
 }
 private boolean usableCode(CaptainAccess record,String captainId,String digest,long now){
  return record!=null&&Objects.equals(captainId,record.getCaptainId())&&record.getActivationExpires()!=null&&
    record.getActivationExpires()>now&&digest.equals(record.getActivationHash());
 }
 private String codeHash(String code,String phone){
  try{
   var bytes=(phoneKey(phone)+":"+code.trim().replace("-","").toUpperCase(Locale.ROOT)).getBytes(java.nio.charset.StandardCharsets.UTF_8);
   return HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
  }catch(java.security.NoSuchAlgorithmException ex){throw new IllegalStateException(ex);}
 }
 @PostMapping("/{id}/captains/{teamId}/reset")
 public Recovery captainReset(@PathVariable String id,@PathVariable String teamId,@RequestHeader("X-Admin-Pin") String pin,@RequestBody ResetRequest req){
  var e=event(id,pin);var p=rosterCaptain(e,teamId,req.captainId());
  if(!sourceActive(e))throw bad("Reopen the source event before recovering access.");
  uniquePhone(e,p.id(),p.phone());
  if(!phoneKey(p.phone()).equals(phoneKey(req.phone())))throw bad("Save the captain phone before generating a code.");
  byte[] bytes=new byte[8];new java.security.SecureRandom().nextBytes(bytes);
  String code=HexFormat.of().withUpperCase().formatHex(bytes).replaceAll("(.{4})(?=.)","$1-");
  long expires=System.currentTimeMillis()+900000L;
  String key=id+":"+teamId;
  var query=org.springframework.data.mongodb.core.query.Query.query(org.springframework.data.mongodb.core.query.Criteria.where("_id").is(key));
  var update=new org.springframework.data.mongodb.core.query.Update().set("captainId",p.id())
   .set("activationHash",codeHash(code,p.phone())).set("activationExpires",expires);
  var old=captainAccess.findById(key);
  if(old.isPresent()&&!Objects.equals(old.get().getCaptainId(),p.id()))update.unset("hash");
  mongo.upsert(query,update,CaptainAccess.class);
  return new Recovery(code,expires);
 }
 @GetMapping("/captain/events") public List<CaptainEvent> captainEvents(){return events.findAll().stream().filter(this::sourceActive).filter(TeamEvent::isCaptainDraft).map(e->new CaptainEvent(e.getId(),e.getName())).toList();}
 private final java.util.concurrent.ConcurrentHashMap<String,Long> captainAttempts=new java.util.concurrent.ConcurrentHashMap<>();
 @PostMapping("/{id}/captain/activate") public CaptainView activate(@PathVariable String id,@RequestBody ActivateRequest req){
  var denied=new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Captain registration unavailable");
  if(req.password()==null||req.password().length()<10||req.password().length()>72)throw bad("Password must contain 10–72 characters");
  if(phoneKey(req.phone()).isEmpty())throw denied;
  var e=events.findById(id).filter(this::sourceActive).filter(TeamEvent::isCaptainDraft).orElseThrow(()->denied);

  var matches=e.getTeams().stream().filter(t->!t.playerIds().isEmpty()&&e.getParticipants().stream().anyMatch(p->!p.cancelled()&&p.id().equals(t.playerIds().get(0))&&phoneKey(p.phone()).equals(phoneKey(req.phone())))).toList();
  if(matches.size()!=1)throw denied;var t=matches.get(0);
  String key=id+":"+t.id();
  if(req.code()!=null&&!req.code().isBlank()){
   if(!req.code().trim().replace("-","").matches("[A-Fa-f0-9]{16}"))throw bad("Check the one-time code from your admin.");
   String digest=codeHash(req.code(),req.phone());
   if(!usableCode(captainAccess.findById(key).orElse(null),t.playerIds().get(0),digest,System.currentTimeMillis()))
    throw bad("Code invalid, expired or already used. Ask the admin for the latest code.");
   var hash=CaptainAccess.hash(req.password());
   var query=org.springframework.data.mongodb.core.query.Query.query(org.springframework.data.mongodb.core.query.Criteria.where("_id").is(key)
     .and("captainId").is(t.playerIds().get(0)).and("activationHash").is(digest)
     .and("activationExpires").gt(System.currentTimeMillis()));
   var update=new org.springframework.data.mongodb.core.query.Update().set("hash",hash).unset("activationHash").unset("activationExpires");
   if(mongo.updateFirst(query,update,CaptainAccess.class).getModifiedCount()!=1)
    throw bad("Code invalid, expired or already used. Check the latest code or ask the admin for another.");
   return captainView(e,t,newSession(e,t,hash));
  }
  if(captainAccess.findById(key).isPresent())throw bad("Use Captain Login if you have a password, or choose Use admin code to set a new one.");
  if((e.getDraftGrade()!=null&&!e.getLateCaptainTeams().contains(t.id()))||e.isTeamsLocked()||!e.getRounds().isEmpty()||!e.getKnockouts().isEmpty())
   throw bad("Drafting has started. Ask the admin for a one-time code and select Use admin code.");
  String hash=CaptainAccess.hash(req.password());
  var c=new CaptainAccess();c.setId(key);c.setCaptainId(t.playerIds().get(0));c.setHash(hash);
  try{mongo.insert(c);}catch(org.springframework.dao.DuplicateKeyException ex){throw new ResponseStatusException(HttpStatus.CONFLICT,"Account already registered");}
  return captainView(e,t,newSession(e,t,hash));
 }
 @PostMapping("/{id}/captain/login") public CaptainView captainLogin(@PathVariable String id,@RequestBody CaptainLogin req){
  var denied=new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Invalid captain credentials");
  if(req.password()==null||req.password().length()>72||phoneKey(req.phone()).isEmpty())throw denied;
  var e=events.findById(id).filter(this::sourceActive).filter(TeamEvent::isCaptainDraft).orElseThrow(()->denied);
  var key=id+":"+phoneKey(req.phone());long now=System.currentTimeMillis();
  captainAttempts.entrySet().removeIf(x->now-x.getValue()>60000);if(captainAttempts.size()>10000)throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
  var last=captainAttempts.put(key,now);if(last!=null&&now-last<2000)throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"Wait before retrying");
  var matches=e.getTeams().stream().filter(t->!t.playerIds().isEmpty()&&e.getParticipants().stream().anyMatch(p->!p.cancelled()&&p.id().equals(t.playerIds().get(0))&&phoneKey(p.phone()).equals(phoneKey(req.phone())))).toList();
  if(matches.size()!=1)throw denied;var t=matches.get(0);var c=captainAccess.findById(id+":"+t.id()).orElseThrow(()->denied);
  if(!Objects.equals(c.getCaptainId(),t.playerIds().get(0))||!CaptainAccess.verify(req.password(),c.getHash()))throw denied;
  return captainView(e,t,newSession(e,t,c.getHash()));
 }
 private CaptainView captainView(TeamEvent e,TeamEvent.Team t,String token){
  var pool=e.getParticipants().stream().filter(p->!p.cancelled()).map(p->new CaptainPlayer(p.id(),p.name(),p.grade(),p.historicalRank(),p.style(),p.preference(),p.description(),e.getTeams().stream().filter(x->x.playerIds().contains(p.id())).map(TeamEvent.Team::name).findFirst().orElse(null))).toList();
  return new CaptainView(e.getName(),t.name(),t.logo(),t.captainRank(),e.getTeamSize(),pool,token,e.getDraftGrade(),e.isDraftPaused(),activeCaptain(e),t.playerIds().stream().map(id->pool.stream().filter(p->Objects.equals(p.id(),id)).map(CaptainPlayer::name).findFirst().orElse("")).toList(),e.isTeamsLocked(),lineupView(e,t));
 }
 private record Session(String eventId,String teamId,String captainId,String hash,long expires) {}
 private final java.util.concurrent.ConcurrentHashMap<String,Session> sessions=new java.util.concurrent.ConcurrentHashMap<>();
 private String newSession(TeamEvent e,TeamEvent.Team t,String verifiedHash){
  long now=System.currentTimeMillis();sessions.entrySet().removeIf(x->x.getValue().expires()<now);
  String token=UUID.randomUUID().toString()+UUID.randomUUID();
  sessions.put(token,new Session(e.getId(),t.id(),t.playerIds().get(0),verifiedHash,now+43200000));return token;
 }
 private TeamEvent.Team sessionTeam(TeamEvent e,String token){
  var x=sessions.get(token);var denied=new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Login again");
  if(x==null||x.expires()<System.currentTimeMillis()||!x.eventId().equals(e.getId())||!sourceActive(e))throw denied;
  var t=e.getTeams().stream().filter(y->y.id().equals(x.teamId())&&Objects.equals(y.playerIds().get(0),x.captainId())).findFirst().orElseThrow(()->denied);
  var c=captainAccess.findById(e.getId()+":"+t.id()).orElseThrow(()->denied);if(!Objects.equals(c.getHash(),x.hash()))throw denied;return t;
 }
 private Integer activeCaptain(TeamEvent e){
  if(e.isTeamsLocked())return null;
  Integer g=e.getDraftGrade();if(g==null||g<2||g>e.getTeamSize())return null;
  if(e.getOverrideCaptain()!=null && e.getTeams().stream().anyMatch(t->Objects.equals(t.captainRank(),e.getOverrideCaptain()) && (t.playerIds().get(g-1)==null||t.playerIds().get(g-1).isBlank())))return e.getOverrideCaptain();
  return e.getTeams().stream().filter(t->t.playerIds().get(g-1)==null||t.playerIds().get(g-1).isBlank()).map(TeamEvent.Team::captainRank).sorted(g%2==0?Comparator.reverseOrder():Comparator.naturalOrder()).findFirst().orElse(null);
 }
 @GetMapping("/{id}/draft") public TeamEvent draftState(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin){return event(id,pin);}
 public record LogoChange(Long version,String logo){}
 @PostMapping("/{id}/teams/{teamId}/logo")
 public TeamEvent changeLogo(@PathVariable String id,@PathVariable String teamId,@RequestHeader("X-Admin-Pin") String pin,@RequestBody LogoChange req){
  var e=event(id,pin);
  checkVersion(e,req.version());
  var t=teamById(e,teamId);
  var logo=Objects.toString(req.logo(),"");
  if(!logo.isEmpty()&&(logo.length()>100000||!logo.matches("data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+")))throw bad("Invalid team logo");
  e.getTeams().set(e.getTeams().indexOf(t),new TeamEvent.Team(t.id(),t.name(),logo,t.playerIds(),t.captainRank()));
  return persist(e);
 }
 public record ExtraPlayer(int grade,String name,String phone){}
 public record ExtraTeam(Long version,String name,List<ExtraPlayer> players){}
 @PostMapping("/{id}/extra-team")
 public TeamEvent extraTeam(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin,@RequestBody ExtraTeam req){
  var e=event(id,pin);
  checkVersion(e,req.version());
  appendLiveTeam(e,req);
  validateTeams(e);
  return persist(e);
 }
 private void appendLiveTeam(TeamEvent e,ExtraTeam req){
  if(!e.isCaptainDraft()||e.isTeamsLocked()||e.getDraftGrade()==null||!e.getRounds().isEmpty()||!e.getKnockouts().isEmpty())
   throw bad("Add teams during setup or an unlocked draft.");
  int size=e.getTeamSize(),rank=e.getTeams().size()+1;
  if(req.name()==null||req.name().isBlank()||req.name().length()>100||req.players()==null||req.players().size()>size)throw bad("Check team name and players");
  var slots=new ArrayList<>(Collections.nCopies(size,""));
  var added=new HashSet<Integer>();
  for(var row:req.players()){
   if(row==null||row.grade()<1||row.grade()>size||!added.add(row.grade())||row.name()==null||row.name().isBlank()||row.name().length()>200)throw bad("Check player names and grades");
   var phone=Objects.toString(row.phone(),"").trim();
   var number=phoneKey(phone);
   if(row.grade()==1?number.isEmpty():(!phone.isEmpty()&&(number.length()<7||number.length()>15)))throw bad("Enter a valid captain phone and check player phones");
   if(e.getParticipants().stream().anyMatch(p->!p.cancelled()&&
      ((!number.isEmpty()&&number.equals(phoneKey(p.phone())))||
       (p.name().trim().equalsIgnoreCase(row.name().trim())&&(number.isEmpty()||phoneKey(p.phone()).isEmpty())))))throw bad("Duplicate player or phone in G"+row.grade());
   String pid=UUID.randomUUID().toString();
   e.getParticipants().add(new TeamEvent.Participant(pid,null,row.name().trim(),phone,false,row.grade(),null,null,null,null));
   if(row.grade()<e.getDraftGrade())slots.set(row.grade()-1,pid);
  }
  for(int i=1;i<=size;i++){
   final int grade=i;
   if((i<e.getDraftGrade()&&slots.get(i-1).isBlank())||e.getParticipants().stream().filter(p->!p.cancelled()&&Objects.equals(p.grade(),grade)).count()<rank)
    throw bad("Include a player for G"+i);
  }
  if(e.getParticipants().size()>1000||e.getParticipants().stream().filter(p->!p.cancelled()).count()/size!=rank)throw bad("Check player count and reserves before adding a team");
  String tid=UUID.randomUUID().toString();
  e.getTeams().add(new TeamEvent.Team(tid,req.name().trim(),"",slots,rank));
  e.getLateCaptainTeams().add(tid);
  e.setDraftPaused(true);
 }
 public record DraftCommand(int grade,boolean paused) {}
 @PostMapping("/{id}/draft") public TeamEvent draftControl(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin,@RequestBody DraftCommand req){
  var e=event(id,pin);if(!e.isCaptainDraft()||e.isTeamsLocked()||!e.getRounds().isEmpty())throw bad("Draft unavailable");validateTeams(e);
  int g=req.grade();if(g<2||g>e.getTeamSize())throw bad("Invalid grade");
  if(e.getTeams().size()<2||e.getTeams().size()!=e.getParticipants().stream().filter(p->!p.cancelled()).count()/e.getTeamSize())throw bad("Save all captains first");
  if(e.getDraftGrade()==null||e.getDraftGrade()!=g){if(e.getDraftGrade()!=null&&activeCaptain(e)!=null)throw bad("Complete active grade first");
   if(e.getDraftGrade()==null&&e.getTeams().stream().anyMatch(t->t.playerIds().subList(1,t.playerIds().size()).stream().anyMatch(x->x!=null&&!x.isBlank())))throw bad("Clear non-captain assignments before starting");
   if(g!=(e.getDraftGrade()==null?2:e.getDraftGrade()+1))throw bad("Activate grades in sequence");
   var assigned=new HashSet<String>();e.getTeams().forEach(t->assigned.addAll(t.playerIds()));
   long available=e.getParticipants().stream().filter(p->!p.cancelled()&&Objects.equals(p.grade(),g)&&!assigned.contains(p.id())).count();
   if(available<e.getTeams().size())throw bad("G"+g+" requires "+e.getTeams().size()+" available players; only "+available+" available. Missing "+(e.getTeams().size()-available)+".");
  e.setOverrideCaptain(null);
  }e.setDraftGrade(g);e.setDraftPaused(req.paused());return persist(e);
 }
 @GetMapping("/{id}/captain/draft") public CaptainView captainState(@PathVariable String id,@RequestHeader("X-Captain-Token") String token){var e=events.findById(id).orElseThrow();return captainView(e,sessionTeam(e,token),token);}
 @PostMapping("/{id}/captain/logout") public void captainLogout(@PathVariable String id,@RequestHeader("X-Captain-Token") String token){sessions.remove(token);}
 public record DraftAdmin(Long version,String action,Integer captainRank) {}
 @PostMapping("/{id}/draft-admin") public TeamEvent draftAdmin(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin,@RequestBody DraftAdmin req){
  var e=event(id,pin);checkVersion(e,req.version());if(!e.isCaptainDraft()||e.isTeamsLocked()||!e.getRounds().isEmpty()||!e.getKnockouts().isEmpty())throw bad("Draft management unavailable");validateTeams(e);
  if("LOCK".equals(req.action())){if(e.getTeams().size()<2||e.getTeams().size()!=e.getParticipants().stream().filter(p->!p.cancelled()).count()/e.getTeamSize()||e.getTeams().stream().anyMatch(t->t.playerIds().stream().anyMatch(x->x==null||x.isBlank())))throw bad("Complete every team before locking");e.setTeamsLocked(true);e.setDraftPaused(false);e.setOverrideCaptain(null);}
  else if("OVERRIDE".equals(req.action())){Integer g=e.getDraftGrade();if(g==null||req.captainRank()==null||e.getTeams().stream().noneMatch(t->Objects.equals(t.captainRank(),req.captainRank())&&(t.playerIds().get(g-1)==null||t.playerIds().get(g-1).isBlank())))throw bad("Choose a captain still waiting for this grade");e.setOverrideCaptain(req.captainRank());}
  else if("UNDO".equals(req.action())){var h=e.getDraftHistory();if(h.isEmpty())throw bad("No selection to undo");var p=h.get(h.size()-1);var t=e.getTeams().stream().filter(x->x.id().equals(p.teamId())).findFirst().orElseThrow();var ids=new ArrayList<>(t.playerIds());if(!Objects.equals(ids.get(p.grade()-1),p.playerId()))throw bad("Selection no longer matches roster");ids.set(p.grade()-1,"");e.getTeams().set(e.getTeams().indexOf(t),new TeamEvent.Team(t.id(),t.name(),t.logo(),ids,t.captainRank()));h.remove(h.size()-1);e.setDraftGrade(p.grade());e.setOverrideCaptain(t.captainRank());e.setDraftPaused(true);}
  else throw bad("Unknown draft action");return persist(e);
 }
 public record PickRequest(String playerId,int grade) {}
 @PostMapping("/{id}/captain/pick") public CaptainView pick(@PathVariable String id,@RequestHeader("X-Captain-Token") String token,@RequestBody PickRequest req){
  var e=events.findById(id).orElseThrow();var t=sessionTeam(e,token);int g=req.grade();
  if(!e.isCaptainDraft()||!e.getRounds().isEmpty()||e.isDraftPaused()||!Objects.equals(e.getDraftGrade(),g)||!Objects.equals(activeCaptain(e),t.captainRank()))throw bad("Not your turn");
  if(e.getParticipants().stream().noneMatch(p->!p.cancelled()&&Objects.equals(p.grade(),g)&&p.id().equals(req.playerId()))||e.getTeams().stream().anyMatch(x->x.playerIds().contains(req.playerId())))throw bad("Player unavailable");
  var ids=new ArrayList<>(t.playerIds());ids.set(g-1,req.playerId());var updated=new TeamEvent.Team(t.id(),t.name(),t.logo(),ids,t.captainRank());e.getTeams().set(e.getTeams().indexOf(t),updated);
  e.setOverrideCaptain(null);e.getDraftHistory().add(new TeamEvent.DraftPick(g,t.id(),req.playerId(),java.time.Instant.now().toString()));persist(e);return captainView(e,updated,token);
 }
 @GetMapping("/sources") public List<Tournament> sources(@RequestHeader("X-Admin-Pin") String pin){return tournaments.findAll().stream().filter(t->allowed(pin,t)).filter(t->!teamAdmin(pin)||"OPEN".equalsIgnoreCase(t.getStatus())).toList();}
 @GetMapping public List<TeamEvent> list(@RequestHeader("X-Admin-Pin") String pin){Set<String> ids=new HashSet<>();tournaments.findAll().stream().filter(t->allowed(pin,t)).forEach(t->ids.add(t.getId()));return events.findAll().stream().filter(e->independent(e)?canManageRoster(e,pin):ids.contains(e.getSourceTournamentId())).toList();}
 @GetMapping("/sources/{id}/participants") public List<TeamEvent.Participant> candidates(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin){source(id,pin);return registrations.findByTournamentIdAndRecordStatusNot(id,"D").stream().filter(r->"Singles".equalsIgnoreCase(r.getFormat())||r.getFormat()==null||r.getFormat().isBlank()).map(r->new TeamEvent.Participant(r.getId(),r.getId(),r.getPlayerName(),r.getPhone(),false)).toList();}
 public record DraftRow(int row,String name,String grade,String team,String priority,String rank,String phone){}
 public record DraftSheet(List<DraftRow> rows,List<TeamEvent.Participant> registrations){}
 @PostMapping("/sources/{id}/draft-sheet")
 public DraftSheet draftSheet(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin,@RequestParam("file") MultipartFile file){
  return parseSheet(file,candidates(id,pin));
 }
 @PostMapping("/draft-sheet")
 public DraftSheet independentSheet(@RequestHeader("X-Admin-Pin") String pin,@RequestParam("file") MultipartFile file){
  requireRosterAdmin(pin);
  return parseSheet(file,List.of());
 }
 private DraftSheet parseSheet(MultipartFile file,List<TeamEvent.Participant> eligible){
  if(file.isEmpty()||file.getSize()>1048576)throw bad("Use an Excel .xlsx file up to 1 MB.");
  try(var stream=file.getInputStream();var book=new XSSFWorkbook(stream)){
   var sheet=book.getSheetAt(0);
   if(sheet.getLastRowNum()>1000)throw bad("Use at most 1,000 player rows.");
   var format=new DataFormatter(Locale.US);
   var rows=new ArrayList<DraftRow>();
   var headers=List.of("Player Name","Grade","Team Name","Captain Priority","Player Rank","Phone");
   for(int i=0;i<=sheet.getLastRowNum();i++){
    var row=sheet.getRow(i);
    if(row==null){if(i==0)throw bad("Missing header. Use the draft template.");continue;}
    // Read only the six roster fields. Legacy sheets may contain a seventh column.
    String[] values=new String[headers.size()];
    for(int j=0;j<values.length;j++){
     var cell=row.getCell(j);
     if(cell!=null&&(cell.getCellType()==CellType.FORMULA||cell.getCellType()==CellType.ERROR))
      throw bad("Row "+(i+1)+" contains a formula or error. Paste values only.");
     values[j]=format.formatCellValue(cell).strip();
     if(j==5&&cell!=null&&cell.getCellType()==CellType.NUMERIC)
      values[j]=java.math.BigDecimal.valueOf(cell.getNumericCellValue()).stripTrailingZeros().toPlainString();
     if(values[j].length()>200)throw bad("Row "+(i+1)+" has a value longer than 200 characters.");
     if(i==0&&!headers.get(j).equalsIgnoreCase(values[j]))throw bad("Use the draft template. Column "+(j+1)+" must be "+headers.get(j)+".");
    }
    if(i>0&&!(values[0]+values[2]+values[3]+values[4]+values[5]).isBlank())
     rows.add(new DraftRow(i+1,values[0],values[1],values[2],values[3],values[4],values[5]));
   }
   if(rows.isEmpty())throw bad("Enter players on the first worksheet.");
   return new DraftSheet(rows,eligible);
  }catch(ResponseStatusException ex){throw ex;}
  catch(Exception ex){throw bad("Cannot read this workbook. Use an unprotected .xlsx draft template.");}
 }
 @PostMapping public TeamEvent create(@RequestHeader("X-Admin-Pin") String pin,@RequestBody TeamEvent e){
  if(independent(e)){
   requireRosterAdmin(pin);
   e.setRosterOwnerHash(CaptainAccess.hash(pin));
  }else{
   var linked=source(e.getSourceTournamentId(),pin);
   if(teamAdmin(pin)&&!"OPEN".equalsIgnoreCase(linked.getStatus()))throw bad("Select an open registration source");
  }
  e.setRounds(new ArrayList<>());e.setKnockouts(new ArrayList<>());e.setSeeds(new ArrayList<>());e.setId(null);e.setVersion(null);e.setTeamsLocked(false);e.setOverrideCaptain(null);e.setDraftGrade(null);e.setDraftPaused(false);e.setDraftHistory(new ArrayList<>());validate(e,pin);validateTeams(e);return events.save(e);}
 @PutMapping("/{id}") public TeamEvent update(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin,@RequestBody TeamEvent e){TeamEvent old=event(id,pin);e.setRosterOwnerHash(old.getRosterOwnerHash());if(old.getDraftGrade()!=null)throw bad("Setup locked during draft");if(!Objects.equals(old.getSourceTournamentId(),e.getSourceTournamentId()))throw bad("Registration source cannot change after creation");if(!Objects.equals(old.getVersion(),e.getVersion()))throw new ResponseStatusException(HttpStatus.CONFLICT,"Reload event before editing");if(old.getRounds()!=null&&!old.getRounds().isEmpty())throw bad("Event setup locked after round generation");e.setRounds(new ArrayList<>());e.setKnockouts(new ArrayList<>());e.setSeeds(new ArrayList<>());e.setId(id);e.setTeamsLocked(false);e.setOverrideCaptain(null);e.setDraftGrade(null);e.setDraftPaused(false);e.setDraftHistory(new ArrayList<>());validate(e,pin);validateTeams(e);try{return events.save(e);}catch(OptimisticLockingFailureException ex){throw new ResponseStatusException(HttpStatus.CONFLICT,"Reload event before editing");}}
 @PostMapping("/{id}/rounds") public TeamEvent generate(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin,@RequestBody Long version){
 TeamEvent e=event(id,pin);checkVersion(e,version);validateTeams(e);
 if(e.getRounds()==null)e.setRounds(new ArrayList<>());
 int n=e.getRounds().size()+1;
 if(e.getKnockouts()!=null&&!e.getKnockouts().isEmpty())throw bad("Knockouts already started");
 if(n>e.getSrrRounds())throw bad("All SRR rounds generated");
 if(e.getTeams().size()<2||e.getTeams().stream().anyMatch(t->t.playerIds().stream().anyMatch(x->x==null||x.isBlank())))throw bad("Complete team formation first");
 if(e.isCaptainDraft()&&!e.isTeamsLocked())throw bad("Lock final teams first");
 if(e.getRounds().stream().anyMatch(r->!complete(r)))throw bad("Finish all lineups and scores first");
 e.getSubmittedOrders().clear();
 if("CUSTOM".equals(e.getRankingRule()))throw bad("Edit round settings and choose Flexible or Same rank. "+limits(e,e.getPairingMode()));
 if(e.getSrrRounds()>maxSrr(e.getTeams().size(),e.getPairingMode()))throw bad(limits(e,e.getPairingMode())+" Or allow repeat pairings.");
 if(e.getRounds().stream().flatMap(r->r.encounters().stream()).flatMap(x->x.matches().stream()).anyMatch(m->m.scoreA()==null||m.scoreB()==null))throw bad("Finalize all previous matches first");
 List<String> order=new ArrayList<>();e.getTeams().forEach(t->order.add(t.id()));
 Map<String,int[]> stats=new HashMap<>();order.forEach(t->stats.put(t,new int[3]));Set<String> seen=new HashSet<>();Set<String> byes=new HashSet<>();
 for(var r:e.getRounds())for(var x:r.encounters()){if(x.b()==null){byes.add(x.a());stats.get(x.a())[0]++;continue;}seen.add(key(x.a(),x.b()));int wa=0,wb=0,pd=0;for(var m:x.matches()){if(m.scoreA()>m.scoreB())wa++;else if(m.scoreB()>m.scoreA())wb++;pd+=m.scoreA()-m.scoreB();}int[] a=stats.get(x.a()),b=stats.get(x.b());if(wa>wb)a[0]++;else if(wb>wa)b[0]++;a[1]+=wa;b[1]+=wb;a[2]+=pd;b[2]-=pd;}
 if(n==1)Collections.shuffle(order);else order.sort((a,b)->{for(int i=0;i<3;i++){int c=Integer.compare(stats.get(b)[i],stats.get(a)[i]);if(c!=0)return c;}return a.compareTo(b);});
 if("REPEAT".equals(e.getPairingMode()))seen.clear();
 List<String[]> pairs=new ArrayList<>();boolean ok=false;if(order.size()%2==0)ok=pair(order,seen,pairs);else for(int i=order.size()-1;i>=0;i--){String bye=order.get(i);if(byes.contains(bye)&&byes.size()<order.size())continue;List<String> rest=new ArrayList<>(order);rest.remove(i);if(pair(rest,seen,pairs)){pairs.add(new String[]{bye,null});ok=true;break;}}
 if(!ok && "FLEXIBLE".equals(e.getPairingMode())){pairs.clear();List<String> rest=new ArrayList<>(order);if(rest.size()%2!=0){String bye=rest.stream().filter(t->!byes.contains(t)).reduce((a,b)->b).orElse(rest.get(rest.size()-1));rest.remove(bye);pairs.add(new String[]{bye,null});}ok=pair(rest,Collections.emptySet(),pairs);}
 if(!ok)throw bad("No unused pairing remains for this draw. Edit round settings to finish at "+e.getRounds().size()+" SRR rounds or allow repeats. Knockout rounds allowed up to "+maxKnockout(e.getTeams().size())+".");
 List<TeamEvent.Encounter> encounters=new ArrayList<>();int slot=0;for(String[] p:pairs){List<TeamEvent.Match> matches=new ArrayList<>();if(p[1]!=null&&!e.isCaptainDraft()){var a=e.getTeams().stream().filter(t->t.id().equals(p[0])).findFirst().orElseThrow();var b=e.getTeams().stream().filter(t->t.id().equals(p[1])).findFirst().orElseThrow();int offset=0;for(int j=0;j<e.getSingles()+e.getDoubles();j++){int size=j<e.getSingles()?1:2;matches.add(new TeamEvent.Match(size==1?"Singles":"Doubles",new ArrayList<>(a.playerIds().subList(offset,offset+size)),new ArrayList<>(b.playerIds().subList(offset,offset+size)),slot%e.getBoards()+1,slot/e.getBoards()+1,null,null));offset+=size;slot++;}}encounters.add(new TeamEvent.Encounter(p[0],p[1],matches));}e.getRounds().add(new TeamEvent.Round(n,encounters));return persist(e);
 }
 public record LineupRequest(int round,List<Integer> order) {}
 public record Fixture(String type,String own,String other,int venue,int wave) {}
 public record LineupView(int round,String opponent,int singles,boolean strict,List<Integer> own,List<Fixture> fixtures) {}
 private List<Integer> submitted(TeamEvent e,String id){
  return e.getSubmittedOrders().stream().filter(s->s.teamId().equals(id)).map(TeamEvent.SubmittedOrder::order).findFirst().orElse(null);
 }
 private TeamEvent.Team teamById(TeamEvent e,String id){
  return e.getTeams().stream().filter(t->t.id().equals(id)).findFirst().orElseThrow();
 }
 private LineupView lineupView(TeamEvent e,TeamEvent.Team t){
  if(!e.isTeamsLocked()||e.getRounds().isEmpty()||!e.getKnockouts().isEmpty())return null;
  var r=e.getRounds().get(e.getRounds().size()-1);
  for(var x:r.encounters()){
   boolean first=t.id().equals(x.a());
   if(!first&&!t.id().equals(x.b()))continue;
   String opponent=x.b()==null?null:teamById(e,first?x.b():x.a()).name();
   var fixtures=x.matches().stream().map(m->new Fixture(m.type(),
    String.join(" / ",names(e,first?m.a():m.b())),String.join(" / ",names(e,first?m.b():m.a())),m.venue(),m.wave())).toList();
   return new LineupView(r.number(),opponent,e.getSingles(),"STRICT".equals(e.getRankingRule()),submitted(e,t.id()),fixtures);
  }
  return null;
 }
 @PostMapping("/{id}/captain/lineup")
 public CaptainView lockLineup(@PathVariable String id,@RequestHeader("X-Captain-Token") String token,@RequestBody LineupRequest req){
  var e=events.findById(id).orElseThrow();
  var t=sessionTeam(e,token);
  submitOrder(e,t,req);
  persist(e);
  return captainView(e,t,token);
 }
 private void submitOrder(TeamEvent e,TeamEvent.Team t,LineupRequest req){
  if(!e.isCaptainDraft()||!e.isTeamsLocked()||!e.getKnockouts().isEmpty()||req.round()<1||
     req.round()!=e.getRounds().size()||submitted(e,t.id())!=null)throw bad("Lineup closed or already submitted");
  var order=req.order();
  int size=e.getTeamSize();
  if(order==null||order.size()!=size||new HashSet<>(order).size()!=size)throw bad("Use each player once");
  for(int i=0;i<size;i++){
   Integer pos=order.get(i);
   if(pos==null||pos<0||pos>=size||("STRICT".equals(e.getRankingRule())&&pos!=i))throw bad("Invalid player position");
  }
  var encounters=e.getRounds().get(req.round()-1).encounters();
  int slot=0;
  for(var x:encounters){
   if(x.b()==null)continue;
   if(!t.id().equals(x.a())&&!t.id().equals(x.b())){slot+=e.getSingles()+e.getDoubles();continue;}
   if(!x.matches().isEmpty())throw bad("Already revealed");
   e.getSubmittedOrders().add(new TeamEvent.SubmittedOrder(t.id(),List.copyOf(order)));
   var left=submitted(e,x.a());
   var right=submitted(e,x.b());
   if(left==null||right==null)return;
   var a=teamById(e,x.a()).playerIds();
   var b=teamById(e,x.b()).playerIds();
   for(int i=0;i<size;slot++){
    int end=i+(i<e.getSingles()?1:2);
    x.matches().add(new TeamEvent.Match(i<e.getSingles()?"Singles":"Doubles",
      left.subList(i,end).stream().map(a::get).toList(),right.subList(i,end).stream().map(b::get).toList(),
      slot%e.getBoards()+1,slot/e.getBoards()+1,null,null));
    i=end;
   }
   return;
  }
  throw bad("No matchup for this team");
 }
 public record RoundSettings(Long version,Integer srr,Integer knockout,String policy,String ranking) {}
 private int maxSrr(int count,String policy){
  return "STRICT".equals(policy)?Math.min(30,count-1+count%2):30;
 }
 private int maxKnockout(int count){return Math.min(5,31-Integer.numberOfLeadingZeros(count));}
 private String limits(TeamEvent e,String policy){
  int count=e.getTeams().size();
  return "For "+count+" teams, choose SRR rounds from "+Math.max(1,e.getRounds().size())+" to "+maxSrr(count,policy)
   +" and knockout rounds from 1 to "+maxKnockout(count)+".";
 }
 @PostMapping("/{id}/round-settings")
 public TeamEvent roundSettings(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin,@RequestBody RoundSettings req){
  var e=event(id,pin);
  checkVersion(e,req.version());
  if(!e.getKnockouts().isEmpty())throw bad("Knockouts already started");
  int count=e.getTeams().size();
  if(count<2)throw bad("Save at least two teams first");
  if(req.policy()==null||!Set.of("STRICT","FLEXIBLE","REPEAT").contains(req.policy()))throw bad("Select a pairing policy");
  if(req.ranking()==null||!Set.of("STRICT","FLEXIBLE").contains(req.ranking()))throw bad("Select Flexible or Same rank before Round 1");
  if(!e.getRounds().isEmpty()&&!Objects.equals(req.ranking(),e.getRankingRule()))throw bad("Lineup rules are locked after Round 1 starts");
  if(e.getRounds().size()>maxSrr(count,req.policy()))throw bad("Choose Flexible or Repeat allowed to preserve generated rounds.");
  if(req.srr()==null||req.knockout()==null||req.srr()<Math.max(1,e.getRounds().size())||
     req.srr()>maxSrr(count,req.policy())||req.knockout()<1||req.knockout()>maxKnockout(count))
   throw bad(limits(e,req.policy()));
  e.setPairingMode(req.policy());
  e.setRankingRule(req.ranking());
  e.setSrrRounds(req.srr());
  e.setKnockoutRounds(req.knockout());
  return persist(e);
 }
 public record PairingSettings(Long version,String mode) {}
 @PostMapping("/{id}/pairing-settings") public TeamEvent pairingSettings(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin,@RequestBody PairingSettings req){var e=event(id,pin);checkVersion(e,req.version());if(e.getKnockouts()!=null&&!e.getKnockouts().isEmpty())throw bad("Knockouts already started");if(req.mode()==null||!Set.of("STRICT","FLEXIBLE","REPEAT").contains(req.mode()))throw bad("Invalid pairing mode");e.setPairingMode(req.mode());return persist(e);}
 @ExceptionHandler(ResponseStatusException.class) public org.springframework.http.ResponseEntity<Map<String,String>> error(ResponseStatusException ex){return org.springframework.http.ResponseEntity.status(ex.getStatusCode()).body(Map.of("message",Objects.toString(ex.getReason(),"Request failed")));}
 private boolean complete(TeamEvent.Round r){return r.encounters().stream().noneMatch(x->x.b()!=null&&x.matches().isEmpty()) && r.encounters().stream().flatMap(x->x.matches().stream()).allMatch(m->m.scoreA()!=null&&m.scoreB()!=null);}
 private String winner(TeamEvent.Encounter x){int w=0,pd=0;for(var m:x.matches()){if(m.scoreA()==null||m.scoreB()==null)throw bad("Finalize all matches first");int d=m.scoreA()-m.scoreB();w+=Integer.signum(d);pd+=d;}if(w==0&&pd==0)throw bad("Tied encounter: resolve scores before advancing");return (w!=0?w:pd)>0?x.a():x.b();}
 private List<Integer> seedOrder(int size){List<Integer> order=new ArrayList<>(List.of(1,2));while(order.size()<size){int n=order.size()*2;List<Integer> next=new ArrayList<>();for(int i:order){next.add(i);next.add(n+1-i);}order=next;}return order;}
 @PostMapping("/{id}/knockouts") public TeamEvent knockout(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin,@RequestBody Long version){
 TeamEvent e=event(id,pin);checkVersion(e,version);if(e.getRounds().size()!=e.getSrrRounds()||!e.getRounds().stream().allMatch(this::complete))throw bad("Complete SRR first");
 if(e.getKnockouts()==null)e.setKnockouts(new ArrayList<>());int n=e.getKnockouts().size()+1;if(n==1)e.setKnockoutRounds(Math.min(e.getKnockoutRounds(),31-Integer.numberOfLeadingZeros(e.getTeams().size())));if(n>e.getKnockoutRounds())throw bad("Tournament completed");List<String> order=new ArrayList<>();
 if(n==1){Map<String,int[]> stats=new HashMap<>();e.getTeams().forEach(t->stats.put(t.id(),new int[3]));for(var r:e.getRounds())for(var x:r.encounters()){int[] a=stats.get(x.a());if(x.b()==null){a[0]++;continue;}int[] b=stats.get(x.b());int wa=0,wb=0,pd=0;for(var m:x.matches()){int d=m.scoreA()-m.scoreB();if(d>0)wa++;if(d<0)wb++;pd+=d;}if(wa>wb)a[0]++;if(wb>wa)b[0]++;a[1]+=wa;b[1]+=wb;a[2]+=pd;b[2]-=pd;}List<String> ranked=new ArrayList<>(stats.keySet());ranked.sort((a,b)->{for(int i=0;i<3;i++){int c=Integer.compare(stats.get(b)[i],stats.get(a)[i]);if(c!=0)return c;}return a.compareTo(b);});int size=1<<e.getKnockoutRounds();if(ranked.size()<size)throw bad("Not enough teams");e.setSeeds(new ArrayList<>(ranked.subList(0,size)));for(int seed:seedOrder(size))order.add(ranked.get(seed-1));}
 else {var prev=e.getKnockouts().get(n-2);if(!complete(prev))throw bad("Finalize previous knockout first");for(var x:prev.encounters())order.add(winner(x));}
 List<TeamEvent.Encounter> encounters=new ArrayList<>();int slot=0;for(int i=0;i<order.size();i+=2){String aid=order.get(i),bid=order.get(i+1);var a=e.getTeams().stream().filter(t->t.id().equals(aid)).findFirst().orElseThrow();var b=e.getTeams().stream().filter(t->t.id().equals(bid)).findFirst().orElseThrow();List<TeamEvent.Match> matches=new ArrayList<>();int offset=0;for(int j=0;j<e.getSingles()+e.getDoubles();j++){int size=j<e.getSingles()?1:2;matches.add(new TeamEvent.Match(size==1?"Singles":"Doubles",new ArrayList<>(a.playerIds().subList(offset,offset+size)),new ArrayList<>(b.playerIds().subList(offset,offset+size)),slot%e.getBoards()+1,slot/e.getBoards()+1,null,null));offset+=size;slot++;}encounters.add(new TeamEvent.Encounter(aid,bid,matches));}e.getKnockouts().add(new TeamEvent.Round(n,encounters));return persist(e);
 }
 private String key(String a,String b){return a.compareTo(b)<0?a+":"+b:b+":"+a;}
 private boolean pair(List<String> ids,Set<String> seen,List<String[]> out){if(ids.isEmpty())return true;String a=ids.get(0);for(int i=1;i<ids.size();i++){String b=ids.get(i);if(seen.contains(key(a,b)))continue;List<String> rest=new ArrayList<>(ids);rest.remove(i);rest.remove(0);out.add(new String[]{a,b});if(pair(rest,seen,out))return true;out.remove(out.size()-1);}return false;}
 public record LinkRequest(Long version,boolean knockout,int round,int encounter,int match) {}
 public record MobileRequest(String token,String phone,long revision,List<TeamEvent.BoardScore> boards,boolean finalizeScore) {}
 public record Card(String event,String stage,String teamA,String teamB,String logoA,String logoB,List<String> playersA,List<String> playersB,String type,int venue,int wave,Integer scoreA,Integer scoreB,List<TeamEvent.BoardScore> boards,long revision,boolean locked) {}
 private record Located(TeamEvent.Round round,TeamEvent.Encounter encounter,int index,boolean ko) { TeamEvent.Match match(){return encounter.matches().get(index);} }
 private Located locate(TeamEvent e,boolean ko,int round,int encounter,int match){var rs=ko?e.getKnockouts():e.getRounds();if(rs==null||round<1||round>rs.size())throw bad("Invalid round");var r=rs.get(round-1);if(encounter<0||encounter>=r.encounters().size())throw bad("Invalid encounter");var x=r.encounters().get(encounter);if(match<0||match>=x.matches().size())throw bad("Invalid match");return new Located(r,x,match,ko);}
 private boolean active(TeamEvent e,Located l){return l.ko()?l.round().number()==e.getKnockouts().size():(e.getKnockouts()==null||e.getKnockouts().isEmpty())&&l.round().number()==e.getRounds().size();}
 public record PublicEvent(String id,String name) {}
 public record PhoneLookup(String phone) {}
 public record MobileLink(String token) {}
 private List<TeamEvent.Round> currentRounds(TeamEvent e){return e.getKnockouts()!=null&&!e.getKnockouts().isEmpty()?e.getKnockouts():e.getRounds();}
 private boolean sourceActive(TeamEvent e){
  if(independent(e))return e.getRosterOwnerHash()!=null;
  return tournaments.findById(e.getSourceTournamentId()).filter(t->!"D".equalsIgnoreCase(t.getRecordStatus())&&!"COMPLETED".equalsIgnoreCase(t.getStatus())).isPresent();}
 @GetMapping("/active-scoring") public List<PublicEvent> activeScoring(){return events.findAll().stream().filter(this::sourceActive).filter(e->{var rs=currentRounds(e);return rs!=null&&!rs.isEmpty()&&rs.get(rs.size()-1).encounters().stream().flatMap(x->x.matches().stream()).anyMatch(m->m.scoreA()==null);}).map(e->new PublicEvent(e.getId(),e.getName())).toList();}
 private String phoneKey(String value){String n=value==null?"":value.replaceAll("[^0-9]","");return n.length()==11&&n.startsWith("1")?n.substring(1):n;}
 @PostMapping("/{id}/mobile-lookup") public MobileLink mobileLookup(@PathVariable String id,@RequestBody PhoneLookup req){String phone=phoneKey(req.phone());if(phone.length()<7)throw bad("Enter registered phone number");for(int attempt=0;attempt<5;attempt++){var e=events.findById(id).filter(this::sourceActive).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));var rs=currentRounds(e);if(rs==null||rs.isEmpty())throw bad("No active round");var ids=new HashSet<String>();for(var p:e.getParticipants())if(!p.cancelled()&&phone.equals(phoneKey(p.phone())))ids.add(p.id());var found=new ArrayList<Located>();boolean ko=e.getKnockouts()!=null&&!e.getKnockouts().isEmpty();var r=rs.get(rs.size()-1);for(var x:r.encounters())for(int i=0;i<x.matches().size();i++){var m=x.matches().get(i);if(m.scoreA()==null&&(m.a().stream().anyMatch(ids::contains)||m.b().stream().anyMatch(ids::contains)))found.add(new Located(r,x,i,ko));}if(found.size()!=1)throw bad(found.isEmpty()?"No unfinished scorecard for this phone":"Multiple matches share this phone; contact Admin for a direct link");var l=found.get(0);var m=l.match();if(m.accessToken()!=null)return new MobileLink(m.accessToken());String token=UUID.randomUUID().toString();l.encounter().matches().set(l.index(),new TeamEvent.Match(m.type(),m.a(),m.b(),m.venue(),m.wave(),m.scoreA(),m.scoreB(),m.boardScores(),token,m.revision()));try{events.save(e);return new MobileLink(token);}catch(OptimisticLockingFailureException ex){}}throw new ResponseStatusException(HttpStatus.CONFLICT,"Please retry lookup");}
 @PostMapping("/{id}/mobile-link") public TeamEvent link(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin,@RequestBody LinkRequest req){var e=event(id,pin);checkVersion(e,req.version());var l=locate(e,req.knockout(),req.round(),req.encounter(),req.match());if(!active(e,l))throw bad("Round locked");var m=l.match();if(m.accessToken()==null){l.encounter().matches().set(l.index(),new TeamEvent.Match(m.type(),m.a(),m.b(),m.venue(),m.wave(),m.scoreA(),m.scoreB(),m.boardScores(),UUID.randomUUID().toString(),m.revision()));return persist(e);}return e;}
 private Located authorized(TeamEvent e,MobileRequest req){if(req.token()==null||req.token().length()!=36||req.phone()==null)throw new ResponseStatusException(HttpStatus.FORBIDDEN);String phone=req.phone().replaceAll("[^0-9]","");if(phone.length()==11&&phone.startsWith("1"))phone=phone.substring(1);if(phone.length()<7)throw new ResponseStatusException(HttpStatus.FORBIDDEN);for(boolean ko:new boolean[]{false,true}){var rs=ko?e.getKnockouts():e.getRounds();if(rs==null)continue;for(var r:rs)for(var x:r.encounters())for(int i=0;i<x.matches().size();i++){var m=x.matches().get(i);if(!req.token().equals(m.accessToken()))continue;for(var p:e.getParticipants()){String n=p.phone()==null?"":p.phone().replaceAll("[^0-9]","");if(n.length()==11&&n.startsWith("1"))n=n.substring(1);if(!p.cancelled()&&phone.equals(n)&&(m.a().contains(p.id())||m.b().contains(p.id())))return new Located(r,x,i,ko);}}}throw new ResponseStatusException(HttpStatus.FORBIDDEN);}
 private List<String> names(TeamEvent e,List<String> ids){return ids.stream().map(id->e.getParticipants().stream().filter(p->p.id().equals(id)).map(TeamEvent.Participant::name).findFirst().orElse("Player")).toList();}
 private Card card(TeamEvent e,Located l){var m=l.match();var a=e.getTeams().stream().filter(t->t.id().equals(l.encounter().a())).findFirst().orElseThrow();var b=e.getTeams().stream().filter(t->t.id().equals(l.encounter().b())).findFirst().orElseThrow();return new Card(e.getName(),(l.ko()?"Knockout ":"SRR ")+l.round().number(),a.name(),b.name(),a.logo(),b.logo(),names(e,m.a()),names(e,m.b()),m.type(),m.venue(),m.wave(),m.scoreA(),m.scoreB(),m.boardScores()==null?List.of():m.boardScores(),m.revision(),!active(e,l)||m.scoreA()!=null);}
 @PostMapping("/{id}/mobile-card") public Card mobileCard(@PathVariable String id,@RequestBody MobileRequest req){var e=events.findById(id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));return card(e,authorized(e,req));}
 @PostMapping("/{id}/mobile-save") public Card mobileSave(@PathVariable String id,@RequestBody MobileRequest req){for(int attempt=0;attempt<5;attempt++){var e=events.findById(id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND));var l=authorized(e,req);var m=l.match();if(!active(e,l)||m.scoreA()!=null)throw bad("Match locked");if(m.revision()!=req.revision())throw new ResponseStatusException(HttpStatus.CONFLICT,"Score changed; reload card");var boards=req.boards();if(boards==null||boards.size()>8)throw bad("Maximum eight boards");int a=0,b=0;for(var row:boards){if(row==null||row.a()<0||row.b()<0||(row.a()>0&&row.b()>0)||row.a()>25||row.b()>25||a>=25||b>=25)throw bad("Invalid board score");a+=row.a();b+=row.b();if(a>25||b>25)throw bad("Maximum 25 points");}if(req.finalizeScore()&&(boards.isEmpty()||a==b))throw bad("Final totals must be unequal");l.encounter().matches().set(l.index(),new TeamEvent.Match(m.type(),m.a(),m.b(),m.venue(),m.wave(),req.finalizeScore()?a:null,req.finalizeScore()?b:null,new ArrayList<>(boards),m.accessToken(),m.revision()+1));try{events.save(e);return card(e,l);}catch(OptimisticLockingFailureException ex){/* retry unrelated match changes */}}throw new ResponseStatusException(HttpStatus.CONFLICT,"Concurrent update; reload card");}
 private void checkVersion(TeamEvent e,Long v){if(!Objects.equals(e.getVersion(),v))throw new ResponseStatusException(HttpStatus.CONFLICT,"Reload event");}
 private TeamEvent persist(TeamEvent e){try{return events.save(e);}catch(OptimisticLockingFailureException ex){throw new ResponseStatusException(HttpStatus.CONFLICT,"Reload event");}}
 public record Score(Long version,int encounter,int match,int a,int b, Integer round, Boolean knockout) {}
 @PostMapping("/{id}/scores") public TeamEvent score(@PathVariable String id,@RequestHeader("X-Admin-Pin") String pin,@RequestBody Score s){TeamEvent e=event(id,pin);checkVersion(e,s.version());if(e.getRounds()==null||e.getRounds().isEmpty()||s.a()<0||s.b()<0||s.a()>25||s.b()>25||s.a()==s.b())throw bad("Enter valid unequal final scores (0–25)");boolean ko=Boolean.TRUE.equals(s.knockout());var list=ko?e.getKnockouts():e.getRounds();if(list==null||list.isEmpty()||(!ko&&e.getKnockouts()!=null&&!e.getKnockouts().isEmpty()))throw bad("Stage locked");var r=list.get(list.size()-1);if(s.round()!=null&&s.round()!=r.number())throw bad("Only latest round editable");if(s.encounter()<0||s.encounter()>=r.encounters().size())throw bad("Invalid encounter");var x=r.encounters().get(s.encounter());if(s.match()<0||s.match()>=x.matches().size())throw bad("Invalid match");var m=x.matches().get(s.match());x.matches().set(s.match(),new TeamEvent.Match(m.type(),m.a(),m.b(),m.venue(),m.wave(),s.a(),s.b(),null,m.accessToken(),m.revision()+1));return persist(e);}
 private void validate(TeamEvent e,String pin){
  if(independent(e)&&(e.getParticipants()==null||e.getParticipants().isEmpty()))throw bad("Apply the Excel roster or add participants before saving.");
  if(e.getName()==null||e.getName().isBlank()||e.getName().length()>200||e.getDate()==null)throw bad("Name and date required");if(e.getTeamSize()<2||e.getTeamSize()>20||e.getSingles()<0||e.getDoubles()<0||e.getSingles()>20||e.getDoubles()>10||e.getSingles()+2*e.getDoubles()!=e.getTeamSize()||e.getSrrRounds()<1||e.getSrrRounds()>30||e.getKnockoutRounds()<1||e.getKnockoutRounds()>5||e.getBoards()<1||e.getBoards()>200||e.getDuration()<1||e.getDuration()>180||!Set.of("FLEXIBLE","STRICT","CUSTOM").contains(e.getRankingRule()==null?"":e.getRankingRule()))throw bad("Invalid event configuration");if(e.getParticipants()==null||e.getParticipants().size()>1000)throw bad("Invalid participant pool");Set<String> ids=new HashSet<>(),regIds=new HashSet<>();Set<String> valid=new HashSet<>();if(!independent(e))candidates(e.getSourceTournamentId(),pin).forEach(p->valid.add(p.registrationId()));for(var p:e.getParticipants()){if(p==null||p.id()==null||p.id().isBlank()||!ids.add(p.id())||p.name()==null||p.name().isBlank()||p.name().length()>200|| (p.registrationId()!=null&&(!valid.contains(p.registrationId())||!regIds.add(p.registrationId()))))throw bad("Invalid or duplicate participant");if(p.grade()!=null&&(p.grade()<1||p.grade()>e.getTeamSize())||p.historicalRank()!=null&&p.historicalRank()<1||p.description()!=null&&p.description().length()>1000||p.style()!=null&&!Set.of("","Offensive","Defensive","Balanced").contains(p.style())||p.preference()!=null&&!Set.of("","Singles","Doubles","Both").contains(p.preference()))throw bad("Invalid player profile");}}
 private void validateTeams(TeamEvent e){
 if(e.getTeams()==null)e.setTeams(new ArrayList<>());
 if(e.getTeams().size()>200)throw bad("Too many teams");
 Set<Integer> captainRanks=new HashSet<>();
 Set<String> active=new HashSet<>(),assigned=new HashSet<>(),ids=new HashSet<>(),names=new HashSet<>();
 e.getParticipants().stream().filter(p->!p.cancelled()).forEach(p->active.add(p.id()));
 for(var t:e.getTeams()){
 if(t==null||t.id()==null||t.id().isBlank()||!ids.add(t.id())||t.name()==null||t.name().isBlank()||t.name().length()>100||!names.add(t.name().trim().toLowerCase(Locale.ROOT))||t.playerIds()==null||t.playerIds().size()!=e.getTeamSize())throw bad("Invalid team or duplicate team name");
 if(t.logo()!=null&&!t.logo().isEmpty()&&(t.logo().length()>100000||!t.logo().matches("data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+")))throw bad("Invalid team logo");
 if(e.isCaptainDraft()){if(t.captainRank()==null||t.captainRank()<1||t.captainRank()>e.getParticipants().stream().filter(p->!p.cancelled()).count()/e.getTeamSize()||!captainRanks.add(t.captainRank()))throw bad("Captain ranks must be unique and within team count"); if(e.getParticipants().stream().noneMatch(p->!p.cancelled()&&Objects.equals(p.grade(),1)&&p.id().equals(t.playerIds().get(0))))throw bad("Select a G1 captain for every team");}
 for(String id:t.playerIds())if(id!=null&&!id.isBlank()&&(!active.contains(id)||!assigned.add(id)))throw bad("Player is cancelled, missing or assigned twice");
 }
 }
}
