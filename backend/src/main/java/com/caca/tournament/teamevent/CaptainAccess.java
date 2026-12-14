package com.caca.tournament.teamevent;
import lombok.Data;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.security.SecureRandom;
import java.security.MessageDigest;
import java.util.Base64;
@Data @Document("team_captain_credentials")
public class CaptainAccess {
 @Id private String id;
 private String captainId;
 private String hash;
 private String activationHash;
 private Long activationExpires;

 private static byte[] derive(String password,byte[] salt){try{var spec=new PBEKeySpec(password.toCharArray(),salt,600000,256);try{return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();}finally{spec.clearPassword();}}catch(Exception e){throw new IllegalStateException(e);}}
 static String hash(String password){byte[] salt=new byte[16];new SecureRandom().nextBytes(salt);return Base64.getEncoder().encodeToString(salt)+":"+Base64.getEncoder().encodeToString(derive(password,salt));}
 static boolean verify(String password,String hash){if(hash==null)return false;var parts=hash.split(":");return parts.length==2&&MessageDigest.isEqual(Base64.getDecoder().decode(parts[1]),derive(password,Base64.getDecoder().decode(parts[0])));}
}
