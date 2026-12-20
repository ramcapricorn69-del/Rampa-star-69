# Exact minimal keeps for Android manifest components & WebView JS bridge
-keep public class com.directsms.client.MainActivity
-keep public class com.directsms.client.DirectSmsMessagingService
-keep public class com.directsms.client.SmsDeliverReceiver
-keep public class com.directsms.client.MmsDeliverReceiver
-keep public class com.directsms.client.RespondViaMessageService
-keep public class com.directsms.client.BootReceiver
-keep public class com.directsms.client.SyncJobService

-keepclassmembers class com.directsms.client.MainActivity$RamChatBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# Strip verbose/debug/info logs in release builds
-assumenosideeffects class android.util.Log {
    public static int v(...);
    public static int d(...);
    public static int i(...);
}
