plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val rawOwnerUrl = (
    project.findProperty("OWNER_APP_URL") as String?
        ?: System.getenv("OWNER_APP_URL")
        ?: "https://your-directsms-host.example.com"
).trim().trimEnd('/')

val safeOwnerUrl = rawOwnerUrl.replace("\\", "").replace("\"", "")

android {
    namespace = "com.directsms.owner"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.directsms.owner"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        buildConfigField("String", "OWNER_APP_URL", "\"$safeOwnerUrl\"")
    }

    androidResources {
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
            // Debug-signed so GitHub Actions produces an installable APK without requiring a PC keystore.
            // Replace with your permanent release keystore before distributing widely.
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
