plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Apply Google Services only when google-services.json is provided (optional for FCM push)
if (file("google-services.json").exists()) {
    apply(plugin = "com.google.gms.google-services")
}

val rawBaseUrl = (
    project.findProperty("DIRECTSMS_BASE_URL") as String?
        ?: System.getenv("RAMCHAT_API_BASE_URL")
        ?: "https://your-directsms-host.example.com"
).trim().trimEnd('/')

val safeBaseUrl = rawBaseUrl.replace("\\", "").replace("\"", "")

android {
    namespace = "com.directsms.client"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.directsms.client"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        buildConfigField("String", "DIRECTSMS_BASE_URL", "\"$safeBaseUrl\"")
    }

    androidResources {
        // Strips 80+ unused translated framework strings without affecting UTF-8 Amharic messages
        localeFilters += listOf("en")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            isCrunchPngs = true
            // Debug-signed so GitHub Actions outputs a tiny, immediately installable APK without a PC keystore.
            // Replace with your permanent release keystore before wider distribution.
            signingConfig = signingConfigs.getByName("debug")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    packaging {
        resources {
            excludes += setOf(
                "META-INF/*.kotlin_module",
                "META-INF/*.version",
                "META-INF/DEPENDENCIES",
                "META-INF/LICENSE*",
                "META-INF/NOTICE*",
                "META-INF/AL2.0",
                "META-INF/LGPL2.1",
                "DebugProbesKt.bin",
                "kotlin-tooling-metadata.json"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.firebase:firebase-messaging:24.1.0")
}
