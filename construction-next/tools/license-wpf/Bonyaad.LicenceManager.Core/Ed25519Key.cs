using System.Security.Cryptography;
using System.Text;
using Org.BouncyCastle.Crypto.Parameters;
using Org.BouncyCastle.Crypto.Signers;

namespace Bonyaad.LicenceManager.Core;

/// <summary>
/// A local Ed25519 signing identity. The private key is deliberately a normal PKCS#8 PEM file:
/// the desktop operator can keep it beside the tool, outside source control, without a server or
/// a passphrase-protected authority database.
/// </summary>
public sealed class Ed25519SigningKey
{
    // RFC 8410 PKCS#8 prefix for an Ed25519 private key containing a 32-byte seed.
    private static readonly byte[] PrivatePrefix =
    {
        0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06,
        0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
    };

    private readonly Ed25519PrivateKeyParameters _private;
    private readonly byte[] _privatePkcs8;

    private Ed25519SigningKey(byte[] seed)
    {
        if (seed.Length != 32)
            throw new ArgumentException("An Ed25519 seed must contain 32 bytes.", nameof(seed));

        byte[] ownedSeed = (byte[])seed.Clone();
        try
        {
            _private = new Ed25519PrivateKeyParameters(ownedSeed, 0);
            _privatePkcs8 = Combine(PrivatePrefix, ownedSeed);
            PublicKey = Ed25519PublicKey.FromRawPublic(_private.GeneratePublicKey().GetEncoded());
        }
        finally
        {
            Array.Clear(ownedSeed, 0, ownedSeed.Length);
        }
    }

    public Ed25519PublicKey PublicKey { get; }

    public string KeyId => PublicKey.KeyId;

    /// <summary>The canonical PKCS#8 DER bytes, also used by the renewal credential HMAC.</summary>
    public byte[] PrivatePkcs8 => (byte[])_privatePkcs8.Clone();

    public string PrivatePem => PemEncode("PRIVATE KEY", _privatePkcs8);

    public static Ed25519SigningKey Generate()
    {
        byte[] seed = RandomNumberGenerator.GetBytes(32);
        try
        {
            return new Ed25519SigningKey(seed);
        }
        finally
        {
            Array.Clear(seed, 0, seed.Length);
        }
    }

    public static Ed25519SigningKey FromPrivatePem(string pem)
    {
        byte[] der = PemDecode(pem, "PRIVATE KEY");
        try
        {
            if (der.Length != PrivatePrefix.Length + 32 || !StartsWith(der, PrivatePrefix))
                throw new InvalidDataException("The private key is not an Ed25519 PKCS#8 PEM key.");

            byte[] seed = new byte[32];
            Buffer.BlockCopy(der, PrivatePrefix.Length, seed, 0, seed.Length);
            try
            {
                return new Ed25519SigningKey(seed);
            }
            finally
            {
                Array.Clear(seed, 0, seed.Length);
            }
        }
        finally
        {
            Array.Clear(der, 0, der.Length);
        }
    }

    public static Ed25519SigningKey FromPrivateFile(string path)
    {
        if (string.IsNullOrWhiteSpace(path))
            throw new ArgumentException("Choose a private key file.", nameof(path));

        byte[] bytes = File.ReadAllBytes(path);
        if (bytes.Length == 0 || bytes.Length > 8192)
            throw new InvalidDataException("The private key file is empty or too large.");
        return FromPrivatePem(Encoding.UTF8.GetString(bytes));
    }

    public void SavePrivateFile(string path, bool overwrite = false)
    {
        if (string.IsNullOrWhiteSpace(path))
            throw new ArgumentException("Choose a private key file.", nameof(path));

        string fullPath = Path.GetFullPath(path);
        string? directory = Path.GetDirectoryName(fullPath);
        if (!string.IsNullOrEmpty(directory))
            Directory.CreateDirectory(directory);

        FileMode mode = overwrite ? FileMode.Create : FileMode.CreateNew;
        using var stream = new FileStream(fullPath, mode, FileAccess.Write, FileShare.None);
        byte[] bytes = Encoding.UTF8.GetBytes(PrivatePem);
        stream.Write(bytes, 0, bytes.Length);
        stream.Flush();
    }

    public byte[] Sign(byte[] payload)
    {
        ArgumentNullException.ThrowIfNull(payload);
        var signer = new Ed25519Signer();
        signer.Init(true, _private);
        signer.BlockUpdate(payload, 0, payload.Length);
        return signer.GenerateSignature();
    }

    private static byte[] Combine(byte[] prefix, byte[] suffix)
    {
        byte[] result = new byte[prefix.Length + suffix.Length];
        Buffer.BlockCopy(prefix, 0, result, 0, prefix.Length);
        Buffer.BlockCopy(suffix, 0, result, prefix.Length, suffix.Length);
        return result;
    }

    private static bool StartsWith(byte[] value, byte[] prefix)
    {
        if (value.Length < prefix.Length)
            return false;
        for (int i = 0; i < prefix.Length; i++)
            if (value[i] != prefix[i])
                return false;
        return true;
    }

    internal static byte[] PemDecode(string pem, string label)
    {
        if (string.IsNullOrWhiteSpace(pem) || pem.Length > 8192)
            throw new InvalidDataException("The PEM key file is empty or too large.");

        string begin = "-----BEGIN " + label + "-----";
        string end = "-----END " + label + "-----";
        int start = pem.IndexOf(begin, StringComparison.Ordinal);
        if (start < 0)
            throw new InvalidDataException("Expected a " + label + " PEM block.");
        int bodyStart = start + begin.Length;
        int finish = pem.IndexOf(end, bodyStart, StringComparison.Ordinal);
        if (finish < 0)
            throw new InvalidDataException("The PEM block is incomplete.");
        if (pem.Substring(0, start).Trim().Length != 0 ||
            pem.Substring(finish + end.Length).Trim().Length != 0)
            throw new InvalidDataException("The PEM file must contain exactly one key block.");

        var base64 = new StringBuilder();
        for (int i = bodyStart; i < finish; i++)
        {
            char c = pem[i];
            if (!char.IsWhiteSpace(c))
                base64.Append(c);
        }
        try
        {
            return Convert.FromBase64String(base64.ToString());
        }
        catch (FormatException ex)
        {
            throw new InvalidDataException("The PEM key contains invalid base64.", ex);
        }
    }

    internal static string PemEncode(string label, byte[] der)
    {
        string base64 = Convert.ToBase64String(der);
        var text = new StringBuilder();
        text.Append("-----BEGIN ").Append(label).Append("-----\n");
        for (int offset = 0; offset < base64.Length; offset += 64)
        {
            int length = Math.Min(64, base64.Length - offset);
            text.Append(base64, offset, length).Append('\n');
        }
        text.Append("-----END ").Append(label).Append("-----\n");
        return text.ToString();
    }
}

/// <summary>An immutable Ed25519 public key used for local signature verification.</summary>
public sealed class Ed25519PublicKey
{
    // RFC 8410 SubjectPublicKeyInfo prefix for a 32-byte Ed25519 public key.
    private static readonly byte[] PublicPrefix =
    {
        0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65,
        0x70, 0x03, 0x21, 0x00,
    };

    private readonly Ed25519PublicKeyParameters _parameters;
    private readonly byte[] _spki;

    private Ed25519PublicKey(byte[] rawPublicKey)
    {
        if (rawPublicKey.Length != 32)
            throw new InvalidDataException("An Ed25519 public key must contain 32 bytes.");
        byte[] owned = (byte[])rawPublicKey.Clone();
        _parameters = new Ed25519PublicKeyParameters(owned, 0);
        _spki = new byte[PublicPrefix.Length + owned.Length];
        Buffer.BlockCopy(PublicPrefix, 0, _spki, 0, PublicPrefix.Length);
        Buffer.BlockCopy(owned, 0, _spki, PublicPrefix.Length, owned.Length);
        Array.Clear(owned, 0, owned.Length);
    }

    public string PublicPem => Ed25519SigningKey.PemEncode("PUBLIC KEY", _spki);

    public string KeyId
    {
        get
        {
            byte[] hash = SHA256.HashData(_spki);
            return Convert.ToHexString(hash).Substring(0, 24).ToUpperInvariant();
        }
    }

    public static Ed25519PublicKey FromRawPublic(byte[] rawPublicKey) => new(rawPublicKey);

    public static Ed25519PublicKey FromPublicPem(string pem)
    {
        byte[] der = Ed25519SigningKey.PemDecode(pem, "PUBLIC KEY");
        try
        {
            if (der.Length != PublicPrefix.Length + 32)
                throw new InvalidDataException("The public key is not an Ed25519 SubjectPublicKeyInfo key.");
            for (int i = 0; i < PublicPrefix.Length; i++)
                if (der[i] != PublicPrefix[i])
                    throw new InvalidDataException("The public key is not an Ed25519 key.");
            byte[] raw = new byte[32];
            Buffer.BlockCopy(der, PublicPrefix.Length, raw, 0, raw.Length);
            try
            {
                return FromRawPublic(raw);
            }
            finally
            {
                Array.Clear(raw, 0, raw.Length);
            }
        }
        finally
        {
            Array.Clear(der, 0, der.Length);
        }
    }

    public bool Verify(byte[] payload, byte[] signature)
    {
        ArgumentNullException.ThrowIfNull(payload);
        ArgumentNullException.ThrowIfNull(signature);
        if (signature.Length != 64)
            return false;
        try
        {
            var signer = new Ed25519Signer();
            signer.Init(false, _parameters);
            signer.BlockUpdate(payload, 0, payload.Length);
            return signer.VerifySignature(signature);
        }
        catch
        {
            return false;
        }
    }
}
