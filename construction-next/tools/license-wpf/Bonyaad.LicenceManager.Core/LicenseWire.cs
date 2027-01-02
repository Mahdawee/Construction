using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Bonyaad.LicenceManager.Core;

/// <summary>Byte-level licence wire format shared with the Node authority and installation gate.</summary>
public static class LicenseWire
{
    public const string LicensePurpose = "bonyaad-license-v1";
    public const string ActivationFormat = "bonyaad-activation-v1";
    public const string RenewalPrefix = "bonyaad-renew/v1";
    public const long MaxLeaseSeconds = 24 * 60 * 60;
    public const long MinTimestamp = 1577836800;
    public const long MaxTimestamp = 7258118400;
    public const long MaxSafeInteger = 9007199254740991;

    private static readonly Regex MachineRegex = new(
        "^BNY1-[0-9A-F]{64}$",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);

    private static readonly Regex UuidRegex = new(
        "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);

    private static readonly Regex TokenRegex = new(
        "\\A[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]{86}\\z",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);

    private static readonly Regex CredentialRegex = new(
        "\\A[A-Za-z0-9_-]{43}\\z",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);

    private static LicenseException Invalid() =>
        new("فایل یا امضای مجوز معتبر نیست.");

    public static string Base64UrlEncode(byte[] bytes) =>
        Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public static byte[] Base64UrlDecode(string value)
    {
        if (string.IsNullOrEmpty(value) || value.Length > 4096)
            throw Invalid();
        foreach (char c in value)
            if (!char.IsAsciiLetterOrDigit(c) && c != '-' && c != '_')
                throw Invalid();
        if (value.Length % 4 == 1)
            throw Invalid();

        string base64 = value.Replace('-', '+').Replace('_', '/');
        base64 = (value.Length % 4) switch
        {
            2 => base64 + "==",
            3 => base64 + "=",
            _ => base64,
        };
        byte[] decoded;
        try
        {
            decoded = Convert.FromBase64String(base64);
        }
        catch (FormatException ex)
        {
            throw new LicenseException("فایل یا امضای مجوز معتبر نیست.", ex);
        }
        if (!string.Equals(Base64UrlEncode(decoded), value, StringComparison.Ordinal))
            throw Invalid();
        return decoded;
    }

    public static string CreateLease(
        Ed25519SigningKey key,
        LicenseRecord record,
        long issuedAt,
        long? expiresAt = null)
    {
        long expiry = expiresAt ?? Math.Min(record.ValidThrough, issuedAt + MaxLeaseSeconds);
        return SignClaim(key, record, issuedAt, "lease", record.Label, record.ValidThrough, expiry, null);
    }

    public static string CreateEnrollment(
        Ed25519SigningKey key,
        LicenseRecord record,
        long issuedAt,
        string credential) =>
        SignClaim(key, record, issuedAt, "enrollment", null, 0, 0, credential);

    public static string CreateDenial(Ed25519SigningKey key, LicenseRecord record, long issuedAt) =>
        SignClaim(key, record, issuedAt, "denial", null, 0, 0, null);

    private static string SignClaim(
        Ed25519SigningKey key,
        LicenseRecord record,
        long issuedAt,
        string kind,
        string? label,
        long validThrough,
        long expiresAt,
        string? credential)
    {
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(
                   stream,
                   new JsonWriterOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }))
        {
            writer.WriteStartObject();
            WriteBase(writer, record, issuedAt);
            writer.WriteString("kind", kind);
            if (kind == "lease")
            {
                writer.WriteString("label", label);
                writer.WriteNumber("validThrough", validThrough);
                writer.WriteNumber("expiresAt", expiresAt);
            }
            else if (kind == "enrollment")
            {
                writer.WriteString("credential", credential);
            }
            writer.WriteEndObject();
            writer.Flush();
        }

        byte[] payload = stream.ToArray();
        return Base64UrlEncode(payload) + "." + Base64UrlEncode(key.Sign(payload));
    }

    private static void WriteBase(Utf8JsonWriter writer, LicenseRecord record, long issuedAt)
    {
        writer.WriteString("purpose", LicensePurpose);
        writer.WriteString("id", record.Id);
        writer.WriteString("machineKey", record.MachineKey);
        writer.WriteNumber("issuedAt", issuedAt);
        writer.WriteNumber("revision", record.Revision);
    }

    public static string CreateActivation(ActivationFile file)
    {
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(
                   stream,
                   new JsonWriterOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }))
        {
            writer.WriteStartObject();
            writer.WriteString("format", ActivationFormat);
            writer.WriteString("lease", file.Lease);
            if (file.Enrollment is not null)
                writer.WriteString("enrollment", file.Enrollment);
            writer.WriteEndObject();
            writer.Flush();
        }
        return Encoding.UTF8.GetString(stream.ToArray());
    }

    public static ActivationFile ParseActivation(string text)
    {
        if (string.IsNullOrWhiteSpace(text) || text.Length > 12000)
            throw Invalid();
        try
        {
            using JsonDocument document = JsonDocument.Parse(text);
            JsonElement root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !TryString(root, "format", out string? format) ||
                format != ActivationFormat ||
                !TryString(root, "lease", out string? lease) ||
                lease.Length > 4096)
                throw Invalid();

            string? enrollment = null;
            if (root.TryGetProperty("enrollment", out JsonElement enrollmentElement))
            {
                if (enrollmentElement.ValueKind != JsonValueKind.String)
                    throw Invalid();
                enrollment = enrollmentElement.GetString();
                if (enrollment is null || enrollment.Length > 4096)
                    throw Invalid();
            }
            return new ActivationFile { Lease = lease, Enrollment = enrollment };
        }
        catch (LicenseException)
        {
            throw;
        }
        catch (Exception ex) when (ex is JsonException or ArgumentException)
        {
            throw new LicenseException("فایل یا امضای مجوز معتبر نیست.", ex);
        }
    }

    public static VerifiedClaim VerifyToken(string token, Ed25519PublicKey publicKey)
    {
        ArgumentNullException.ThrowIfNull(publicKey);
        if (string.IsNullOrEmpty(token) || token.Length > 4096 || !TokenRegex.IsMatch(token))
            throw Invalid();

        string[] parts = token.Split('.');
        if (parts.Length != 2)
            throw Invalid();
        byte[] payload;
        byte[] signature;
        try
        {
            payload = Base64UrlDecode(parts[0]);
            signature = Base64UrlDecode(parts[1]);
        }
        catch (LicenseException)
        {
            throw;
        }
        catch (Exception ex)
        {
            throw new LicenseException("فایل یا امضای مجوز معتبر نیست.", ex);
        }
        if (signature.Length != 64 || !publicKey.Verify(payload, signature))
            throw Invalid();

        try
        {
            using JsonDocument document = JsonDocument.Parse(Encoding.UTF8.GetString(payload));
            JsonElement root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !TryString(root, "purpose", out string? purpose) ||
                purpose != LicensePurpose ||
                !TryString(root, "id", out string? id) ||
                !UuidRegex.IsMatch(id) ||
                !TryString(root, "machineKey", out string? machineKey) ||
                !MachineRegex.IsMatch(machineKey) ||
                !TryInteger(root, "issuedAt", out long issuedAt) ||
                !IsTimestamp(issuedAt) ||
                !TryInteger(root, "revision", out long revision) ||
                revision < 1 ||
                !TryString(root, "kind", out string? kind))
                throw Invalid();

            if (kind == "enrollment")
            {
                if (!TryString(root, "credential", out string? credential) ||
                    !CredentialRegex.IsMatch(credential))
                    throw Invalid();
                return BaseClaim(kind, id, machineKey, issuedAt, revision, credential: credential);
            }
            if (kind == "denial")
                return BaseClaim(kind, id, machineKey, issuedAt, revision);

            if (kind != "lease" ||
                !TryString(root, "label", out string? label) ||
                string.IsNullOrWhiteSpace(label) ||
                label.Length > 150 ||
                !TryInteger(root, "expiresAt", out long expiresAt) ||
                !IsTimestamp(expiresAt) ||
                !TryInteger(root, "validThrough", out long validThrough) ||
                !IsTimestamp(validThrough) ||
                expiresAt <= issuedAt ||
                expiresAt - issuedAt > MaxLeaseSeconds ||
                expiresAt > validThrough)
                throw Invalid();
            return BaseClaim(
                kind,
                id,
                machineKey,
                issuedAt,
                revision,
                label,
                expiresAt,
                validThrough);
        }
        catch (LicenseException)
        {
            throw;
        }
        catch (Exception ex) when (ex is JsonException or ArgumentException or FormatException)
        {
            throw new LicenseException("فایل یا امضای مجوز معتبر نیست.", ex);
        }
    }

    public static VerifiedClaim VerifyActivation(ActivationFile file, Ed25519PublicKey publicKey)
    {
        VerifiedClaim lease = VerifyToken(file.Lease, publicKey);
        if (lease.Kind != "lease")
            throw Invalid();
        if (file.Enrollment is not null)
        {
            VerifiedClaim enrollment = VerifyToken(file.Enrollment, publicKey);
            if (enrollment.Kind != "enrollment" ||
                enrollment.Id != lease.Id ||
                enrollment.MachineKey != lease.MachineKey ||
                enrollment.IssuedAt != lease.IssuedAt ||
                enrollment.Revision != lease.Revision)
                throw Invalid();
        }
        return lease;
    }

    public static string RenewalCredential(byte[] privatePkcs8, LicenseRecord record)
    {
        ArgumentNullException.ThrowIfNull(privatePkcs8);
        ArgumentNullException.ThrowIfNull(record);
        string input = RenewalPrefix + "\0" + record.Id + "\0" + record.MachineKey + "\0" +
                       record.Binding.ToString(CultureInfo.InvariantCulture);
        using var hmac = new HMACSHA256(privatePkcs8);
        return Base64UrlEncode(hmac.ComputeHash(Encoding.UTF8.GetBytes(input)));
    }

    private static VerifiedClaim BaseClaim(
        string kind,
        string id,
        string machineKey,
        long issuedAt,
        long revision,
        string? label = null,
        long? expiresAt = null,
        long? validThrough = null,
        string? credential = null) =>
        new()
        {
            Kind = kind,
            Id = id,
            MachineKey = machineKey,
            IssuedAt = issuedAt,
            Revision = revision,
            Label = label,
            ExpiresAt = expiresAt,
            ValidThrough = validThrough,
            Credential = credential,
        };

    private static bool TryString(
        JsonElement root,
        string name,
        [NotNullWhen(true)] out string? value)
    {
        value = null;
        if (!root.TryGetProperty(name, out JsonElement element) ||
            element.ValueKind != JsonValueKind.String)
            return false;
        value = element.GetString();
        return value is not null;
    }

    private static bool TryInteger(JsonElement root, string name, out long value)
    {
        value = 0;
        if (!root.TryGetProperty(name, out JsonElement element) ||
            element.ValueKind != JsonValueKind.Number)
            return false;
        if (element.TryGetInt64(out long integer))
        {
            if (integer < 0 || integer > MaxSafeInteger)
                return false;
            value = integer;
            return true;
        }
        if (!element.TryGetDouble(out double number) ||
            !double.IsFinite(number) ||
            number < 0 ||
            number > MaxSafeInteger ||
            Math.Truncate(number) != number)
            return false;
        value = (long)number;
        return true;
    }

    private static bool IsTimestamp(long value) => value >= MinTimestamp && value <= MaxTimestamp;
}
