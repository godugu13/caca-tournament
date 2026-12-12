package com.caca.tournament.teamevent;
import lombok.Data;
import org.springframework.data.annotation.Id;
import org.springframework.data.annotation.Version;
import org.springframework.data.mongodb.core.mapping.Document;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
@Data @Document("team_events")
public class TeamEvent {
 @Id private String id;
 @Version private Long version;
 private String sourceTournamentId;
 private String name;
 private LocalDate date;
 private int teamSize=5, srrRounds=5, knockoutRounds=3, singles=1, doubles=2, boards=12, duration=35;
 private String rankingRule="FLEXIBLE";
 private List<Participant> participants=new ArrayList<>();
 private List<Team> teams=new ArrayList<>();
 private List<Round> rounds=new ArrayList<>();
 private List<Round> knockouts=new ArrayList<>();
 private List<String> seeds=new ArrayList<>();
 public record Round(int number,List<Encounter> encounters) {}
 public record Encounter(String a,String b,List<Match> matches) {}
 public record BoardScore(int a,int b) {}
 public record Match(String type,List<String> a,List<String> b,int venue,int wave,Integer scoreA,Integer scoreB,List<BoardScore> boardScores,String accessToken,Long revision) {
  public Match { revision = revision == null ? 0L : revision; }
  public Match(String type,List<String> a,List<String> b,int venue,int wave,Integer scoreA,Integer scoreB){this(type,a,b,venue,wave,scoreA,scoreB,null,null,0L);}
 }
 public record Team(String id,String name,String logo,List<String> playerIds) {}
 public record Participant(String id,String registrationId,String name,String phone,boolean cancelled) {}
}
