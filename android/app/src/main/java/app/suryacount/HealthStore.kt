package app.suryacount

import android.content.Context
import android.content.Intent
import androidx.activity.result.contract.ActivityResultContract
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.metadata.Device
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.units.Energy
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId

/**
 * Saves each practice to Health Connect (the health store on the phone), so Google Fit and other
 * apps show it. It only WRITES: the exercise session and its active calories. It reads nothing,
 * and Health Connect keeps the data on the phone.
 */
object HealthStore {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    val PERMISSIONS: Set<String> = setOf(
        HealthPermission.getWritePermission(ExerciseSessionRecord::class),
        HealthPermission.getWritePermission(ActiveCaloriesBurnedRecord::class),
        HealthPermission.getWritePermission(TotalCaloriesBurnedRecord::class),
    )
    /** The first two are what saving needs; total calories (added later) is asked for but optional. */
    private val NEEDED: Set<String> = setOf(
        HealthPermission.getWritePermission(ExerciseSessionRecord::class),
        HealthPermission.getWritePermission(ActiveCaloriesBurnedRecord::class),
    )
    private val TOTAL = HealthPermission.getWritePermission(TotalCaloriesBurnedRecord::class)

    /** "available", "update" (Health Connect must be installed or updated) or "none". */
    @JvmStatic
    fun status(context: Context): String = when (HealthConnectClient.getSdkStatus(context)) {
        HealthConnectClient.SDK_AVAILABLE -> "available"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update"
        else -> "none"
    }

    @JvmStatic
    fun permissionContract(): ActivityResultContract<Set<String>, Set<String>> =
        PermissionController.createRequestPermissionResultContract()

    @JvmStatic
    fun permissionIntent(context: Context): Intent = permissionContract().createIntent(context, PERMISSIONS)

    @JvmStatic
    fun allGranted(granted: Set<String>): Boolean = granted.containsAll(NEEDED)

    /** Calls back with how many of the asked-for permissions are still missing (0 = all allowed). */
    @JvmStatic
    fun missingCount(context: Context, done: (Int) -> Unit) {
        if (status(context) != "available") { done(-1); return }
        scope.launch {
            val n = try {
                val g = HealthConnectClient.getOrCreate(context).permissionController.getGrantedPermissions()
                PERMISSIONS.count { it !in g }
            } catch (e: Exception) { -1 }
            done(n)
        }
    }

    /** Health Connect's own settings screen, where the person can allow the app by hand. */
    @JvmStatic
    fun settingsIntent(): Intent = Intent(
        if (android.os.Build.VERSION.SDK_INT >= 34) "android.health.connect.action.HEALTH_HOME_SETTINGS"
        else "androidx.health.ACTION_HEALTH_CONNECT_SETTINGS"
    )

    /** Calls back with true when both write permissions are granted. */
    @JvmStatic
    fun checkGranted(context: Context, done: (Boolean) -> Unit) {
        if (status(context) != "available") { done(false); return }
        scope.launch {
            val ok = try {
                HealthConnectClient.getOrCreate(context).permissionController.getGrantedPermissions().containsAll(NEEDED)
            } catch (e: Exception) { false }
            done(ok)
        }
    }

    /** Writes one practice: a yoga session from start to end, with the rounds in the title, and its calories. */
    @JvmStatic
    fun save(context: Context, startMs: Long, endMs: Long, kcal: Double, totalKcal: Double, title: String, done: (Boolean) -> Unit) {
        if (status(context) != "available" || endMs <= startMs) { done(false); return }
        scope.launch {
            val ok = try {
                val start = Instant.ofEpochMilli(startMs)
                val end = Instant.ofEpochMilli(endMs)
                val zone = ZoneId.systemDefault().rules
                val device = Device(type = Device.TYPE_PHONE)
                val records = mutableListOf<androidx.health.connect.client.records.Record>(
                    ExerciseSessionRecord(
                        startTime = start, startZoneOffset = zone.getOffset(start),
                        endTime = end, endZoneOffset = zone.getOffset(end),
                        metadata = Metadata.activelyRecorded(device),
                        exerciseType = ExerciseSessionRecord.EXERCISE_TYPE_YOGA,
                        title = title,
                    )
                )
                if (kcal > 0) records.add(
                    ActiveCaloriesBurnedRecord(
                        startTime = start, startZoneOffset = zone.getOffset(start),
                        endTime = end, endZoneOffset = zone.getOffset(end),
                        energy = Energy.kilocalories(kcal),
                        metadata = Metadata.activelyRecorded(device),
                    )
                )
                val client = HealthConnectClient.getOrCreate(context)
                client.insertRecords(records)
                // Total calories (exercise + resting) is what Google Fit shows for a session. It is written on
                // its own, so a phone that has not allowed it yet still saves the session and active calories.
                if (totalKcal > 0 && TOTAL in client.permissionController.getGrantedPermissions()) {
                    client.insertRecords(listOf(
                        TotalCaloriesBurnedRecord(
                            startTime = start, startZoneOffset = zone.getOffset(start),
                            endTime = end, endZoneOffset = zone.getOffset(end),
                            energy = Energy.kilocalories(totalKcal),
                            metadata = Metadata.activelyRecorded(device),
                        )
                    ))
                }
                true
            } catch (e: Exception) {
                android.util.Log.e("SuryaHealth", "save failed", e)
                false
            }
            done(ok)
        }
    }
}
