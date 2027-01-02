using System.Collections.ObjectModel;
using System.Globalization;
using System.IO;
using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Bonyaad.LicenceManager.Core;
using Microsoft.Win32;

namespace Bonyaad.LicenceManager;

public partial class MainWindow : Window
{
    private static readonly TimeSpan KabulOffset = TimeSpan.FromHours(4.5);
    private static readonly PersianCalendar Persian = new();

    private readonly ObservableCollection<LicenseRow> _rows = new();
    private LicenseService? _service;
    private string? _editingId;
    private string? _currentActivationJson;
    private bool _refreshing;

    public MainWindow()
    {
        InitializeComponent();
        RecordsGrid.ItemsSource = _rows;
        ValidDate.Calendar = new PersianCalendar();
        KeyPathText.Text = Path.Combine(DefaultDataDirectory, "signing-key.pem");
        NewLicense();

        if (File.Exists(KeyPathText.Text))
            LoadKey(KeyPathText.Text);
        else
            SetStatus("برای شروع، یک کلید تازه بسازید یا فایل کلید خصوصی را انتخاب کنید.");
    }

    private static string DefaultDataDirectory =>
        Path.Combine(AppContext.BaseDirectory, "Bonyaad-License-Data");

    private static DateTimeOffset KabulNow => DateTimeOffset.UtcNow.ToOffset(KabulOffset);

    private void BrowseKeyClick(object sender, RoutedEventArgs e) =>
        Run(() =>
        {
            var dialog = new OpenFileDialog
            {
                Title = "باز کردن فایل کلید خصوصی",
                Filter = "PEM files (*.pem)|*.pem|All files (*.*)|*.*",
                CheckFileExists = true,
                Multiselect = false,
            };
            if (dialog.ShowDialog(this) == true)
                LoadKey(dialog.FileName);
        });

    private void CreateKeyClick(object sender, RoutedEventArgs e) =>
        Run(() =>
        {
            string path = KeyPathText.Text.Trim();
            if (path.Length == 0)
                path = Path.Combine(DefaultDataDirectory, "signing-key.pem");
            if (File.Exists(path) &&
                MessageBox.Show(
                    this,
                    "فایل کلید در این مسیر وجود دارد. برای جایگزینی آن مطمئن هستید؟ دفتر مجوزهای قبلی دست نمی‌خورد.",
                    "جایگزینی کلید",
                    MessageBoxButton.YesNo,
                    MessageBoxImage.Warning) != MessageBoxResult.Yes)
                return;

            Ed25519SigningKey key = Ed25519SigningKey.Generate();
            key.SavePrivateFile(path, overwrite: true);
            LoadKey(path);
            if (_service is not null)
                SetStatus("جفت کلید تازه ساخته شد. فایل خصوصی را از گیت و از مشتری دور نگه دارید.");
        });

    private void LoadKey(string path)
    {
        try
        {
            string fullPath = Path.GetFullPath(path);
            Ed25519SigningKey key = Ed25519SigningKey.FromPrivateFile(fullPath);
            string? directory = Path.GetDirectoryName(fullPath);
            if (string.IsNullOrWhiteSpace(directory))
                directory = DefaultDataDirectory;
            var service = new LicenseService(directory, key);
            _service = service;
            _editingId = null;
            KeyPathText.Text = fullPath;
            PublicKeyText.Text = key.PublicKey.PublicPem;
            KeyStatusText.Text = "کلید باز شد · شناسهٔ محلی " + key.KeyId + " · " + directory;
            RefreshRows();
            NewLicense();
            SetStatus("کلید و دفتر محلی با موفقیت باز شدند.");
        }
        catch (Exception ex)
        {
            _service = null;
            _rows.Clear();
            RecordsGrid.Items.Refresh();
            UpdateStats();
            PublicKeyText.Clear();
            KeyStatusText.Text = "کلید باز نشد.";
            SetStatus(FriendlyError(ex), true);
        }
    }

    private void ExportPublicKeyClick(object sender, RoutedEventArgs e) =>
        Run(() =>
        {
            LicenseService service = RequireService();
            var dialog = new SaveFileDialog
            {
                Title = "دریافت کلید عمومی",
                FileName = "public.pem",
                DefaultExt = ".pem",
                Filter = "PEM files (*.pem)|*.pem|All files (*.*)|*.*",
                OverwritePrompt = true,
            };
            if (dialog.ShowDialog(this) == true)
            {
                File.WriteAllText(dialog.FileName, service.Key.PublicKey.PublicPem, new UTF8Encoding(false));
                SetStatus("کلید عمومی دریافت شد؛ این فایل راز نیست.");
            }
        });

    private void RefreshClick(object sender, RoutedEventArgs e) =>
        Run(() =>
        {
            RequireService().Reload();
            RefreshRows();
            SetStatus("فهرست مجوزها تازه شد.");
        });

    private void NewLicenseClick(object sender, RoutedEventArgs e) => NewLicense();

    private void NewLicense()
    {
        _editingId = null;
        _currentActivationJson = null;
        EditorTitle.Text = "مجوز تازه";
        LabelText.Clear();
        MachineText.Clear();
        OnlineCheck.IsChecked = false;
        RevokedCheck.IsChecked = false;
        RevokedCheck.Visibility = Visibility.Collapsed;
        SetValidityFrom(KabulNow.AddDays(30));
        LicenseText.Clear();
        HandoverMeta.Text = "پس از صدور، متن و فایل امضاشده اینجا آماده می‌شود.";
        RecordsGrid.SelectedItem = null;
    }

    private void RecordsSelectionChanged(object sender, SelectionChangedEventArgs e)
    {
        if (!_refreshing && RecordsGrid.SelectedItem is LicenseRow row)
            LoadEditor(row);
    }

    private void LoadEditor(LicenseRow row)
    {
        _editingId = row.Id;
        EditorTitle.Text = "ویرایش مجوز";
        LabelText.Text = row.Record.Label;
        MachineText.Text = row.Record.MachineKey;
        SetValidityFrom(DateTimeOffset.FromUnixTimeSeconds(row.Record.ValidThrough));
        OnlineCheck.IsChecked = row.Record.Online;
        RevokedCheck.Visibility = Visibility.Visible;
        RevokedCheck.IsChecked = row.Record.Revoked;
        _currentActivationJson = null;
        LicenseText.Clear();
        HandoverMeta.Text = "برای این ردیف فایل تازه صادر کنید.";
    }

    private void EditLicenseClick(object sender, RoutedEventArgs e)
    {
        string? id = (sender as Button)?.Tag as string;
        LicenseRow? row = _rows.FirstOrDefault(item => item.Id == id);
        if (row is null)
            return;
        RecordsGrid.SelectedItem = row;
        RecordsGrid.ScrollIntoView(row);
        LoadEditor(row);
    }

    private void SaveLicenseClick(object sender, RoutedEventArgs e) =>
        Run(() =>
        {
            LicenseService service = RequireService();
            LicenseRecord? before = _editingId is null
                ? null
                : service.Records.FirstOrDefault(record => record.Id == _editingId);
            var input = before?.Copy() ?? new LicenseRecord();
            input.Label = LabelText.Text;
            input.MachineKey = MachineText.Text.Trim().ToUpperInvariant();
            input.ValidThrough = ReadValidity();
            input.Online = OnlineCheck.IsChecked == true;
            input.Revoked = RevokedCheck.Visibility == Visibility.Visible && RevokedCheck.IsChecked == true;

            LicenseRecord saved = service.Save(input, _editingId);
            _editingId = saved.Id;
            RefreshRows();
            LicenseRow? row = _rows.FirstOrDefault(item => item.Id == saved.Id);
            if (row is not null)
            {
                RecordsGrid.SelectedItem = row;
                LoadEditor(row);
            }

            if (saved.Revoked)
            {
                _currentActivationJson = null;
                LicenseText.Clear();
                HandoverMeta.Text = "مجوز لغو شد؛ فایل تازه‌ای صادر نشد.";
                SetStatus("لغو در دفتر ثبت شد. فایل قبلی تا پایان اعتبار خود ممکن است هنوز کار کند.");
            }
            else
            {
                ActivationFile activation = service.Issue(saved.Id);
                ShowActivation(activation, saved);
                SetStatus("مجوز ذخیره و امضا شد؛ متن و فایل آن برای مشتری آماده است.");
            }
        });

    private void ExportLicenseClick(object sender, RoutedEventArgs e) =>
        Run(() =>
        {
            string? id = (sender as Button)?.Tag as string;
            if (id is null)
                throw new LicenseException("مجوز را انتخاب کنید.");
            ActivationFile activation = IssueFor(id);
            SaveActivation(activation, id, false);
        });

    private void SaveLicenseFileClick(object sender, RoutedEventArgs e) =>
        Run(() => SaveCurrentActivation(false));

    private void SaveTextClick(object sender, RoutedEventArgs e) =>
        Run(() => SaveCurrentActivation(true));

    private void SaveCurrentActivation(bool jsonExtension)
    {
        if (string.IsNullOrWhiteSpace(_currentActivationJson))
            throw new LicenseException("نخست یک فایل مجوز صادر کنید.");
        string? id = _editingId ?? "license";
        SaveActivationText(_currentActivationJson, id, jsonExtension);
    }

    private void SaveActivation(ActivationFile activation, string id, bool jsonExtension) =>
        SaveActivationText(LicenseWire.CreateActivation(activation), id, jsonExtension);

    private void SaveActivationText(string json, string id, bool jsonExtension)
    {
        var dialog = new SaveFileDialog
        {
            Title = "دریافت فایل امضاشده",
            FileName = "bonyaad-" + id + (jsonExtension ? ".json" : ".bonyaad-license"),
            DefaultExt = jsonExtension ? ".json" : ".bonyaad-license",
            Filter = jsonExtension
                ? "JSON files (*.json)|*.json|All files (*.*)|*.*"
                : "Licence files (*.bonyaad-license)|*.bonyaad-license|JSON files (*.json)|*.json|All files (*.*)|*.*",
            OverwritePrompt = true,
        };
        if (dialog.ShowDialog(this) == true)
        {
            File.WriteAllText(dialog.FileName, json, new UTF8Encoding(false));
            SetStatus("فایل امضاشده دریافت شد؛ آن را فقط به مسئول همان نصب بفرستید.");
        }
    }

    private void CopyLicenseClick(object sender, RoutedEventArgs e) =>
        Run(() =>
        {
            if (string.IsNullOrWhiteSpace(_currentActivationJson))
                throw new LicenseException("متن مجوز هنوز صادر نشده است.");
            Clipboard.SetText(_currentActivationJson);
            SetStatus("متن مجوز کاپی شد؛ آن را برای مسئول همان نصب بفرستید.");
        });

    private void TestKeyClick(object sender, RoutedEventArgs e) =>
        Run(TestSelectedLicense);

    private void TestLicenseClick(object sender, RoutedEventArgs e) =>
        Run(() =>
        {
            string? id = (sender as Button)?.Tag as string;
            if (id is null)
                throw new LicenseException("مجوز را انتخاب کنید.");
            TestLicense(id);
        });

    private void TestSelectedLicense()
    {
        if (RecordsGrid.SelectedItem is not LicenseRow row)
            throw new LicenseException("برای آزمون، نخست یک مجوز معتبر را انتخاب کنید.");
        TestLicense(row.Id);
    }

    private void TestLicense(string id)
    {
        LicenseService service = RequireService();
        ActivationFile activation = service.Issue(id);
        VerifiedClaim claim = service.VerifyOwn(activation);
        LicenseRecord record = service.Records.First(record => record.Id == id);
        ShowActivation(activation, record);
        SetStatus("امضا و ساختار فایل تأیید شد؛ اعتبار تا " +
                  FormatKabul(claim.ExpiresAt ?? record.ValidThrough) + ".");
    }

    private ActivationFile IssueFor(string id)
    {
        LicenseService service = RequireService();
        ActivationFile activation = service.Issue(id);
        LicenseRecord record = service.Records.First(record => record.Id == id);
        ShowActivation(activation, record);
        return activation;
    }

    private void ShowActivation(ActivationFile activation, LicenseRecord record)
    {
        _currentActivationJson = LicenseWire.CreateActivation(activation);
        LicenseText.Text = _currentActivationJson;
        HandoverMeta.Text = record.Label + " · " + FormatKabul(record.ValidThrough);
    }

    private void SearchTextChanged(object sender, TextChangedEventArgs e) => RefreshRows();

    private void Quick30Click(object sender, RoutedEventArgs e) => SetValidityFrom(KabulNow.AddDays(30));
    private void Quick90Click(object sender, RoutedEventArgs e) => SetValidityFrom(KabulNow.AddDays(90));
    private void Quick365Click(object sender, RoutedEventArgs e) => SetValidityFrom(KabulNow.AddDays(365));

    private void RefreshRows()
    {
        _refreshing = true;
        try
        {
            string? selectedId = RecordsGrid.SelectedItem is LicenseRow selected ? selected.Id : _editingId;
            string term = SearchText.Text.Trim();
            _rows.Clear();
            if (_service is not null)
            {
                foreach (LicenseRecord record in _service.Records.OrderByDescending(record => record.UpdatedAt))
                {
                    if (term.Length > 0 &&
                        !record.Label.Contains(term, StringComparison.OrdinalIgnoreCase) &&
                        !record.MachineKey.Contains(term, StringComparison.OrdinalIgnoreCase))
                        continue;
                    _rows.Add(new LicenseRow(record));
                }
            }
            RecordsGrid.Items.Refresh();
            EmptyRecordsText.Visibility = _rows.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
            UpdateStats();
            if (selectedId is not null)
            {
                LicenseRow? selected = _rows.FirstOrDefault(row => row.Id == selectedId);
                if (selected is not null)
                    RecordsGrid.SelectedItem = selected;
            }
        }
        finally
        {
            _refreshing = false;
        }
    }

    private void UpdateStats()
    {
        long now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        int total = _service?.Records.Count ?? 0;
        int valid = _service?.Records.Count(record => !record.Revoked && record.ValidThrough > now) ?? 0;
        int soon = _service?.Records.Count(record =>
                       !record.Revoked && record.ValidThrough > now && record.ValidThrough - now <= 30L * 86400) ?? 0;
        int revoked = _service?.Records.Count(record => record.Revoked) ?? 0;
        TotalStat.Text = PersianNumber(total);
        ValidStat.Text = PersianNumber(valid);
        SoonStat.Text = PersianNumber(soon);
        RevokedStat.Text = PersianNumber(revoked);
    }

    private LicenseService RequireService() =>
        _service ?? throw new LicenseException("نخست یک فایل کلید خصوصی باز کنید.");

    private void SetValidityFrom(DateTimeOffset value)
    {
        DateTimeOffset kabul = value.ToOffset(KabulOffset);
        ValidDate.SelectedDate = kabul.Date;
        ValidTime.Text = kabul.ToString("HH:mm", CultureInfo.InvariantCulture);
    }

    private long ReadValidity()
    {
        if (ValidDate.SelectedDate is not DateTime date)
            throw new LicenseException("تاریخ ختم قرارداد را انتخاب کنید.");
        string[] parts = ValidTime.Text.Trim().Split(':');
        if (parts.Length != 2 ||
            !int.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out int hour) ||
            !int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out int minute) ||
            hour < 0 || hour > 23 || minute < 0 || minute > 59)
            throw new LicenseException("ساعت را به شکل HH:mm وارد کنید.");
        DateTime local = DateTime.SpecifyKind(date.Date.AddHours(hour).AddMinutes(minute), DateTimeKind.Unspecified);
        return new DateTimeOffset(local, KabulOffset).ToUnixTimeSeconds();
    }

    private static string FormatKabul(long unixSeconds)
    {
        DateTimeOffset value = DateTimeOffset.FromUnixTimeSeconds(unixSeconds).ToOffset(KabulOffset);
        DateTime date = value.DateTime;
        return string.Format(
            CultureInfo.InvariantCulture,
            "{0:0000}/{1:00}/{2:00} {3:00}:{4:00}",
            Persian.GetYear(date),
            Persian.GetMonth(date),
            Persian.GetDayOfMonth(date),
            value.Hour,
            value.Minute);
    }

    private static string PersianNumber(int value)
    {
        var result = new StringBuilder();
        foreach (char c in value.ToString(CultureInfo.InvariantCulture))
            result.Append(c switch
            {
                '0' => '۰',
                '1' => '۱',
                '2' => '۲',
                '3' => '۳',
                '4' => '۴',
                '5' => '۵',
                '6' => '۶',
                '7' => '۷',
                '8' => '۸',
                '9' => '۹',
                _ => c,
            });
        return result.ToString();
    }

    private void Run(Action action)
    {
        try
        {
            action();
        }
        catch (Exception ex)
        {
            string message = FriendlyError(ex);
            SetStatus(message, true);
            MessageBox.Show(this, message, "عملیات انجام نشد", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private static string FriendlyError(Exception ex) => ex switch
    {
        LicenseException => ex.Message,
        FileNotFoundException => "فایل کلید پیدا نشد؛ مسیر را بررسی کنید.",
        InvalidDataException => "فایل کلید یا دفتر معتبر نیست؛ فرمت PEM یا محتوای فایل را بررسی کنید.",
        UnauthorizedAccessException => "دسترسی به فایل یا پوشه مجاز نیست.",
        IOException => "خواندن یا نوشتن فایل ناموفق بود؛ مسیر و دسترسی‌ها را بررسی کنید.",
        _ => ex.Message,
    };

    private void SetStatus(string message, bool error = false)
    {
        StatusText.Text = message;
        StatusText.Foreground = error ? FindResource("DangerBrush") as Brush : FindResource("MutedBrush") as Brush;
    }

    public sealed class LicenseRow
    {
        public LicenseRow(LicenseRecord record)
        {
            Record = record;
        }

        public LicenseRecord Record { get; }
        public string Id => Record.Id;
        public string Label => Record.Label;
        public string MachinePreview => Record.MachineKey.Length > 25
            ? Record.MachineKey.Substring(0, 25) + "…"
            : Record.MachineKey;
        public string ValidThroughDisplay => FormatKabul(Record.ValidThrough);
        public string StatusDisplay => Record.Revoked
            ? "لغو"
            : Record.ValidThrough > DateTimeOffset.UtcNow.ToUnixTimeSeconds() ? "معتبر" : "پایان‌یافته";
    }
}
