using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Bonyaad.LicenceManager.Core;

/// <summary>
/// Local licence registry and signing operations. It has no dependency on a repository, a browser,
/// a publisher file, or a network service.
/// </summary>
public sealed class LicenseService
{
    private static readonly Regex MachineRegex = new(
        "^BNY1-[0-9A-F]{64}$",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);

    private static readonly Regex UuidRegex = new(
        "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);

    private static readonly Regex CredentialRegex = new(
        "\\A[A-Za-z0-9_-]{43}\\z",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);

    private static readonly JsonSerializerOptions RegistryJsonOptions = new()
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        WriteIndented = false,
    };

    private readonly Func<long> _clock;
    private List<LicenseRecord> _records = new();

    public LicenseService(string directory, Ed25519SigningKey key, Func<long>? clock = null)
    {
        if (string.IsNullOrWhiteSpace(directory))
            throw new ArgumentException("Choose a data folder.", nameof(directory));
        Key = key ?? throw new ArgumentNullException(nameof(key));
        DataDirectory = Path.GetFullPath(directory);
        _clock = clock ?? (() => DateTimeOffset.UtcNow.ToUnixTimeSeconds());
        Directory.CreateDirectory(DataDirectory);
        Reload();
    }

    public Ed25519SigningKey Key { get; }

    public string DataDirectory { get; }

    public string RegistryPath => Path.Combine(DataDirectory, "registry.json");

    public IReadOnlyList<LicenseRecord> Records => _records;

    public void Reload()
    {
        if (!File.Exists(RegistryPath))
        {
            _records = new List<LicenseRecord>();
            return;
        }

        try
        {
            string text = File.ReadAllText(RegistryPath, Encoding.UTF8);
            if (text.Length > 12 * 1024 * 1024)
                throw new LicenseException("فایل دفتر مجوزها بیش از حد بزرگ است.");
            LicenseRegistry? registry = JsonSerializer.Deserialize<LicenseRegistry>(text, RegistryJsonOptions);
            if (registry is null || registry.Records is null)
                throw new LicenseException("فایل دفتر مجوزها آسیب دیده است.");
            if (!string.Equals(registry.Authority, Key.KeyId, StringComparison.Ordinal))
                throw new LicenseException(
                    "این دفتر با کلید دیگری ساخته شده است. برای جلوگیری از مخلوط شدن مجوزها، پوشهٔ دادهٔ دیگری انتخاب کنید.");

            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (LicenseRecord? record in registry.Records)
            {
                if (record is null || !ValidateStoredRecord(record) || !seen.Add(record.Id))
                    throw new LicenseException("فایل دفتر مجوزها آسیب دیده است.");
            }
            _records = registry.Records;
        }
        catch (LicenseException)
        {
            throw;
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException or FormatException or ArgumentException)
        {
            throw new LicenseException("فایل دفتر مجوزها خوانده نشد؛ آن را دوباره بررسی کنید.", ex);
        }
    }

    public LicenseRecord Save(LicenseRecord input, string? existingId = null, long? now = null)
    {
        ArgumentNullException.ThrowIfNull(input);
        long at = now ?? _clock();
        if (!IsTimestamp(at))
            throw new LicenseException("ساعت سیستم صدور را بررسی کنید.");

        string label = input.Label?.Trim() ?? string.Empty;
        string machineKey = input.MachineKey?.Trim().ToUpperInvariant() ?? string.Empty;
        if (label.Length == 0 || label.Length > 150 || HasControlCharacter(label) ||
            !MachineRegex.IsMatch(machineKey) || !IsTimestamp(input.ValidThrough))
            throw new LicenseException("نام، Machine Key و تاریخ ختم مجوز را درست وارد کنید.");

        int editIndex = existingId is null ? -1 : _records.FindIndex(r => r.Id == existingId);
        if (existingId is not null && editIndex < 0)
            throw new LicenseException("مجوز یافت نشد؛ فهرست را تازه کنید.");
        LicenseRecord? before = editIndex >= 0 ? _records[editIndex] : null;
        if (before is not null && input.Revision != before.Revision)
            throw new LicenseException("مجوز تغییر کرده است. فهرست را تازه کنید.");
        if (before is null && (input.Revoked || input.ValidThrough <= at))
            throw new LicenseException("تاریخ ختم مجوز تازه باید در آینده باشد.");
        if (before is null && _records.Count >= 20000)
            throw new LicenseException("ظرفیت دفتر به پایان رسیده است.");

        bool active = !input.Revoked && input.ValidThrough > at;
        if (active && _records.Where((record, index) => index != editIndex)
                .Any(record => !record.Revoked && record.ValidThrough > at && record.MachineKey == machineKey))
            throw new LicenseException("برای این دستگاه یک مجوز فعال موجود است؛ همان را ویرایش کنید.");

        var next = new List<LicenseRecord>(_records);
        var after = new LicenseRecord
        {
            Id = before?.Id ?? Guid.NewGuid().ToString(),
            Label = label,
            MachineKey = machineKey,
            ValidThrough = input.ValidThrough,
            Online = input.Online,
            Revoked = input.Revoked,
            Revision = before is null ? 1 : before.Revision + 1,
            Binding = before is null ? 1 : before.MachineKey == machineKey ? before.Binding : before.Binding + 1,
            CreatedAt = before?.CreatedAt ?? at,
            UpdatedAt = at,
        };
        if (before is null)
            next.Add(after);
        else
            next[editIndex] = after;

        Persist(next);
        _records = next;
        return after.Copy();
    }

    public ActivationFile Issue(string id, long? now = null)
    {
        LicenseRecord record = Find(id);
        long at = now ?? _clock();
        if (!IsTimestamp(at) || at < record.UpdatedAt - 60)
            throw new LicenseException("ساعت سیستم صدور را بررسی کنید.");
        if (record.Revoked || record.ValidThrough <= at)
            throw new LicenseException("مجوز لغو یا منقضی است؛ فایل معتبر صادر نمی‌شود.");

        string lease = LicenseWire.CreateLease(Key, record, at);
        string? enrollment = record.Online
            ? LicenseWire.CreateEnrollment(Key, record, at, LicenseWire.RenewalCredential(Key.PrivatePkcs8, record))
            : null;
        return new ActivationFile { Lease = lease, Enrollment = enrollment };
    }

    public VerifiedClaim VerifyOwn(ActivationFile file)
    {
        ArgumentNullException.ThrowIfNull(file);
        return LicenseWire.VerifyActivation(file, Key.PublicKey);
    }

    /// <summary>
    /// Implements the same renewal decision as the Node issuer. The desktop UI normally issues a
    /// fresh file directly; this method is also useful for an optional local renewal endpoint.
    /// </summary>
    public string? Renew(string id, string machineKey, string credential, long? now = null)
    {
        if (id is null || machineKey is null || credential is null ||
            !UuidRegex.IsMatch(id) ||
            !MachineRegex.IsMatch(machineKey) ||
            !CredentialRegex.IsMatch(credential))
            return null;
        LicenseRecord? record = _records.FirstOrDefault(r => r.Id == id);
        if (record is null || record.MachineKey != machineKey)
            return null;
        string expected = LicenseWire.RenewalCredential(Key.PrivatePkcs8, record);
        if (!CryptographicOperations.FixedTimeEquals(
                Encoding.ASCII.GetBytes(credential),
                Encoding.ASCII.GetBytes(expected)))
            return null;

        long at = now ?? _clock();
        if (!IsTimestamp(at) || at < record.UpdatedAt - 60)
            return null;
        if (record.Revoked || record.ValidThrough <= at)
            return LicenseWire.CreateDenial(Key, record, at);
        if (!record.Online)
            return null;
        return LicenseWire.CreateLease(Key, record, at);
    }

    private LicenseRecord Find(string id)
    {
        LicenseRecord? record = _records.FirstOrDefault(r => r.Id == id);
        return record ?? throw new LicenseException("مجوز یافت نشد.");
    }

    private void Persist(List<LicenseRecord> records)
    {
        var registry = new LicenseRegistry { Authority = Key.KeyId, Records = records };
        string json = JsonSerializer.Serialize(registry, RegistryJsonOptions);
        string temporary = Path.Combine(DataDirectory, "registry.json." + Guid.NewGuid().ToString("N") + ".tmp");
        try
        {
            File.WriteAllText(temporary, json, new UTF8Encoding(false));
            File.Move(temporary, RegistryPath, true);
        }
        finally
        {
            if (File.Exists(temporary))
                File.Delete(temporary);
        }
    }

    private static bool ValidateStoredRecord(LicenseRecord record)
    {
        if (record.Id is null || record.Label is null || record.MachineKey is null ||
            !UuidRegex.IsMatch(record.Id) || string.IsNullOrWhiteSpace(record.Label) ||
            record.Label.Length > 150 || HasControlCharacter(record.Label) ||
            !MachineRegex.IsMatch(record.MachineKey) || !IsTimestamp(record.ValidThrough) ||
            !IsTimestamp(record.CreatedAt) || !IsTimestamp(record.UpdatedAt) ||
            record.Revision < 1 || record.Revision > LicenseWire.MaxSafeInteger ||
            record.Binding < 1 || record.Binding > LicenseWire.MaxSafeInteger)
            return false;
        return true;
    }

    private static bool IsTimestamp(long value) =>
        value >= LicenseWire.MinTimestamp && value <= LicenseWire.MaxTimestamp;

    private static bool HasControlCharacter(string value)
    {
        foreach (char c in value)
            if (c >= '\0' && c <= '\u001f')
                return true;
        return false;
    }
}
