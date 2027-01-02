using System.Text.Json.Serialization;

namespace Bonyaad.LicenceManager.Core;

public sealed class LicenseException : Exception
{
    public LicenseException(string message) : base(message)
    {
    }

    public LicenseException(string message, Exception innerException) : base(message, innerException)
    {
    }
}

/// <summary>The on-disk registry shape shared with the existing licence authority.</summary>
public sealed class LicenseRecord
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = string.Empty;

    [JsonPropertyName("label")]
    public string Label { get; set; } = string.Empty;

    [JsonPropertyName("machineKey")]
    public string MachineKey { get; set; } = string.Empty;

    [JsonPropertyName("validThrough")]
    public long ValidThrough { get; set; }

    [JsonPropertyName("online")]
    public bool Online { get; set; }

    [JsonPropertyName("revoked")]
    public bool Revoked { get; set; }

    [JsonPropertyName("revision")]
    public long Revision { get; set; }

    [JsonPropertyName("binding")]
    public long Binding { get; set; }

    [JsonPropertyName("createdAt")]
    public long CreatedAt { get; set; }

    [JsonPropertyName("updatedAt")]
    public long UpdatedAt { get; set; }

    public LicenseRecord Copy() => new()
    {
        Id = Id,
        Label = Label,
        MachineKey = MachineKey,
        ValidThrough = ValidThrough,
        Online = Online,
        Revoked = Revoked,
        Revision = Revision,
        Binding = Binding,
        CreatedAt = CreatedAt,
        UpdatedAt = UpdatedAt,
    };
}

public sealed class LicenseRegistry
{
    [JsonPropertyName("authority")]
    public string Authority { get; set; } = string.Empty;

    [JsonPropertyName("records")]
    public List<LicenseRecord> Records { get; set; } = new();
}

public sealed class ActivationFile
{
    [JsonPropertyName("format")]
    public string Format { get; set; } = LicenseWire.ActivationFormat;

    [JsonPropertyName("lease")]
    public string Lease { get; set; } = string.Empty;

    [JsonPropertyName("enrollment")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Enrollment { get; set; }
}

/// <summary>A validated claim after its signature and all licence invariants have been checked.</summary>
public sealed class VerifiedClaim
{
    public string Kind { get; init; } = string.Empty;
    public string Id { get; init; } = string.Empty;
    public string MachineKey { get; init; } = string.Empty;
    public long IssuedAt { get; init; }
    public long Revision { get; init; }
    public string? Label { get; init; }
    public long? ExpiresAt { get; init; }
    public long? ValidThrough { get; init; }
    public string? Credential { get; init; }
}
