using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Shared.Options;

namespace Shared.Extensions;

public static class CorsExtensions
{
    public const string FrontendPolicy = "frontend";

    extension(IServiceCollection services)
    {
        /// <summary>
        /// Allows the browser frontend (Vite dev server by default) to call the API
        /// directly. Origins come from the <see cref="CorsOptions.SectionName"/> section.
        /// </summary>
        public IServiceCollection AddFrontendCors(IConfiguration configuration)
        {
            services
                .AddOptions<CorsOptions>()
                .BindConfiguration(CorsOptions.SectionName)
                .ValidateDataAnnotations()
                .ValidateOnStart();

            var options = configuration
                .GetSection(CorsOptions.SectionName)
                .Get<CorsOptions>() ?? new CorsOptions();

            services.AddCors(cors => cors.AddPolicy(FrontendPolicy, policy =>
                policy
                    .WithOrigins(options.AllowedOrigins)
                    .AllowAnyHeader()
                    .AllowAnyMethod()));

            return services;
        }
    }

    extension(WebApplication app)
    {
        /// <summary>
        /// Must run before authentication so preflight requests are answered without a token.
        /// </summary>
        public WebApplication UseFrontendCors()
        {
            app.UseCors(FrontendPolicy);
            return app;
        }
    }
}
