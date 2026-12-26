package com.msm.eli;

import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import android.os.Build;

@CapacitorPlugin(name = "EliBiometric")
public class EliBiometricPlugin extends Plugin {
    @PluginMethod
    public void authenticate(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            JSObject unavailable = new JSObject();
            unavailable.put("authenticated", false);
            unavailable.put("available", false);
            call.resolve(unavailable);
            return;
        }

        final int authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG
            | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
        BiometricManager manager = BiometricManager.from(getContext());
        int availability = manager.canAuthenticate(authenticators);
        if (availability != BiometricManager.BIOMETRIC_SUCCESS) {
            JSObject unavailable = new JSObject();
            unavailable.put("authenticated", false);
            unavailable.put("available", false);
            unavailable.put("status", availability);
            call.resolve(unavailable);
            return;
        }

        if (!(getActivity() instanceof FragmentActivity)) {
            call.reject("احراز هویت امن اندروید در این صفحه در دسترس نیست.");
            return;
        }

        FragmentActivity activity = (FragmentActivity) getActivity();
        String reason = call.getString("reason", "تأیید عملیات حساس در ELI");
        BiometricPrompt.PromptInfo prompt = new BiometricPrompt.PromptInfo.Builder()
            .setTitle("تأیید هویت صاحب گوشی")
            .setSubtitle(reason)
            .setAllowedAuthenticators(authenticators)
            .build();

        BiometricPrompt biometricPrompt = new BiometricPrompt(
            activity,
            ContextCompat.getMainExecutor(getContext()),
            new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    JSObject out = new JSObject();
                    out.put("authenticated", true);
                    out.put("available", true);
                    call.resolve(out);
                }

                @Override
                public void onAuthenticationError(int errorCode, CharSequence errString) {
                    if (errorCode == BiometricPrompt.ERROR_USER_CANCELED
                        || errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON
                        || errorCode == BiometricPrompt.ERROR_CANCELED) {
                        JSObject out = new JSObject();
                        out.put("authenticated", false);
                        out.put("available", true);
                        out.put("cancelled", true);
                        call.resolve(out);
                    } else {
                        call.reject("احراز هویت انجام نشد: " + errString);
                    }
                }
            }
        );
        biometricPrompt.authenticate(prompt);
    }
}
