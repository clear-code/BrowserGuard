/*
This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.

Copyright (c) 2026 ClearCode Inc.
*/

using System.Text.RegularExpressions;
using BrowserGuard.Common;

namespace BrowserGuard.NetLogger
{
    // Replaces what looks confidential with ***, before an entry is kept or
    // sent anywhere. The rules follow Chronos Tracer's, so that the same text
    // comes out alike in both logs.
    //
    // A text that cannot be checked (a rule that does not compile, a match that
    // takes too long) is replaced as a whole rather than let through.
    internal sealed class NetLogMasker
    {
        internal const string Mask = "***";
        // Longer texts are cut here: the cost of checking one has to be bounded,
        // and what was not checked must not be recorded.
        internal const int MaxLength = 8192;
        // Dropped from the end of a text that was cut, where a value may have
        // been split into something the rules no longer recognise.
        private const int CutTail = 32;
        private const int MaxDecodings = 3;

        private const RegexOptions Options =
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
        private static readonly TimeSpan MatchTimeout = TimeSpan.FromMilliseconds(200);

        // Group 1 is kept and group 2, the value, is replaced.
        private static readonly Regex[] Secrets =
        {
            Build(@"(Authorization\s*:\s*(?:(?:Bearer|Basic|Digest|Token|NTLM|Negotiate)\s+)?)([^\s""']+)"),
            Build(@"(--?(?:token|password|passwd|pwd|secret|api[-_]?key|access[-_]?key|client[-_]?secret|auth)\s+)(?!-)(""[^""]*""|'[^']*'|[^\s""']+)"),
            Build(@"((?:password|passwd|pwd|pass|secret|token|api[-_]?key|access[-_]?key|client[-_]?secret)\s*[=:]\s*)(""[^""]*""|'[^']*'|[^\s""';&]+)"),
            Build(@"(\bBearer\s+)([A-Za-z0-9._~+/=\-]{8,})"),
            Build(@"(://[^/\s:@]+:)([^@\s/]+)(?=@)"),
        };

        private static readonly (Regex Pattern, Func<string, bool>? Check)[] Standard =
        {
            // Card numbers, then the 12 digit individual number.
            (Build(@"(?<![0-9])[0-9](?:[ -]?[0-9]){12,18}(?![0-9])"), IsCardNumber),
            (Build(@"(?<![0-9][ -]?)[0-9]{4}(?:[ -]?[0-9]{4}){2}(?![ -]?[0-9])"), IsIndividualNumber),
            // The lookbehind keeps a long run without an @ from being rescanned
            // from each of its characters.
            (Build(@"(?<![A-Za-z0-9._%+\-])[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}"), null),
            // Telephone numbers: international, mobile, and land lines.
            (Build(@"\+81[- ]?[0-9]{1,4}[- ]?[0-9]{1,4}[- ]?[0-9]{3,4}(?![0-9])"), null),
            (Build(@"(?<![0-9])0[789]0-?[0-9]{4}-?[0-9]{4}(?![0-9])"), null),
            (Build(@"(?<![0-9])0[0-9]{1,4}-[0-9]{1,4}-[0-9]{4}(?![0-9])"), null),
        };

        // What a URL is made of, between the characters that structure it.
        private static readonly Regex Component = Build(@"[^/?&=#;\s]+");

        private readonly bool useStandard;
        private readonly bool broken;
        private readonly List<Regex> partRules = new();
        private readonly List<Regex> wholeRules = new();
        private readonly Logger? logger;
        private bool warnedTimeout;

        internal NetLogMasker(NetLogMaskingConfig? config, Logger? logger = null)
        {
            this.logger = logger;
            config ??= new();

            // Only an explicit Light lowers the protection; a misspelling does not.
            if (string.Equals(config.Level?.Trim(), "Light", StringComparison.OrdinalIgnoreCase))
            {
                return;
            }

            useStandard = config.UseStandardRules;
            var number = 0;
            foreach (var rule in config.Rules ?? Array.Empty<NetLogMaskRuleConfig>())
            {
                number++;
                if (string.IsNullOrEmpty(rule?.Pattern))
                {
                    continue;
                }
                try
                {
                    Add(rule);
                }
                catch (ArgumentException)
                {
                    broken = true;
                    // The pattern may itself be confidential, so it is not named.
                    logger?.Log($"NetLogMasker: rule {number} is not a valid regular expression; every text is masked");
                }
            }
        }

        private void Add(NetLogMaskRuleConfig rule)
        {
            const string prefix = "regex:";
            if (rule.Pattern.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            {
                partRules.Add(Build(rule.Pattern[prefix.Length..]));
                return;
            }

            var pattern = Regex.Escape(rule.Pattern).Replace(@"\*", ".*").Replace(@"\?", ".");
            if (string.Equals(rule.Scope?.Trim(), "Whole", StringComparison.OrdinalIgnoreCase))
            {
                wholeRules.Add(Build($@"\A(?:{pattern})\z", RegexOptions.Singleline));
            }
            else
            {
                partRules.Add(Build(pattern, RegexOptions.Singleline));
            }
        }

        internal string Apply(string text)
        {
            if (text.Length == 0)
            {
                return text;
            }
            if (broken)
            {
                return Mask;
            }
            try
            {
                return ApplyRules(Cut(text));
            }
            catch (RegexMatchTimeoutException)
            {
                if (!warnedTimeout)
                {
                    warnedTimeout = true;
                    logger?.Log("NetLogMasker: a rule took too long, so the whole text was masked");
                }
                return Mask;
            }
        }

        private string ApplyRules(string text)
        {
            if (IsWhole(text) || Decodings(text).Any(IsWhole))
            {
                return Mask;
            }

            var masked = ReplaceParts(text);
            // A value can be hidden from the rules by percent encoding. It is
            // looked at decoded, but what is recorded stays as it was written.
            masked = Component.Replace(masked, match =>
                Decodings(match.Value).Any(Changes) ? Mask : match.Value);

            // Something that only shows across several components cannot be
            // pointed at in the original, so the whole of it goes.
            return Decodings(masked).Any(Changes) ? Mask : masked;
        }

        private bool IsWhole(string text) => wholeRules.Any(rule => rule.IsMatch(text));

        private bool Changes(string text) => ReplaceParts(text) != text;

        private string ReplaceParts(string text)
        {
            foreach (var secret in Secrets)
            {
                text = secret.Replace(text, match =>
                    match.Groups[2].Value == Mask ? match.Value : match.Groups[1].Value + Mask);
            }
            if (useStandard)
            {
                foreach (var (pattern, check) in Standard)
                {
                    text = pattern.Replace(text, match =>
                        check is null || check(match.Value) ? Mask : match.Value);
                }
            }
            foreach (var rule in partRules)
            {
                text = rule.Replace(text, match => match.Length == 0 ? "" : Mask);
            }
            return text;
        }

        // A + is a space in a query and itself elsewhere, so both are tried.
        private static IEnumerable<string> Decodings(string text)
        {
            foreach (var start in new[] { text, text.Replace('+', ' ') }.Distinct())
            {
                if (start != text)
                {
                    yield return start;
                }
                var current = start;
                for (var round = 0; round < MaxDecodings; round++)
                {
                    var decoded = Uri.UnescapeDataString(current);
                    if (decoded == current)
                    {
                        break;
                    }
                    yield return current = decoded;
                }
            }
        }

        private static string Cut(string text)
        {
            if (text.Length <= MaxLength)
            {
                return text;
            }
            var length = MaxLength - CutTail;
            if (char.IsHighSurrogate(text[length - 1]))
            {
                length--;
            }
            return text[..length] + Mask;
        }

        private static Regex Build(string pattern, RegexOptions extra = RegexOptions.None) =>
            new(pattern, Options | extra, MatchTimeout);

        private static int[] Digits(string text) =>
            text.Where(char.IsAsciiDigit).Select(c => c - '0').ToArray();

        // The Luhn check.
        private static bool IsCardNumber(string text)
        {
            var sum = 0;
            var doubled = false;
            foreach (var digit in Digits(text).Reverse())
            {
                var value = doubled ? digit * 2 : digit;
                sum += value > 9 ? value - 9 : value;
                doubled = !doubled;
            }
            return sum % 10 == 0;
        }

        // The check digit of the individual number is its last digit.
        private static bool IsIndividualNumber(string text)
        {
            var digits = Digits(text);
            var sum = 0;
            for (var n = 1; n <= 11; n++)
            {
                sum += digits[11 - n] * (n <= 6 ? n + 1 : n - 5);
            }
            var rest = sum % 11;
            return digits[11] == (rest <= 1 ? 0 : 11 - rest);
        }
    }
}
